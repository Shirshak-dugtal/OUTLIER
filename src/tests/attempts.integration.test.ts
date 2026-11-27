import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { parseDateKey } from "@/lib/dates";
import { GAME_IDS, SCORING, scoringFor, type GameId } from "@/lib/games";
import { findAcceptedAnswer } from "@/lib/answers";
import { rarityScore } from "@/lib/scoring";
import { ensureDailyChallenges } from "@/server/challenges";
import {
  advanceAttempt,
  getPlayState,
  startAttempt,
  submitAnswer,
  suggestAnswerSpelling,
} from "@/server/attempts";
import {
  finalizeChallenge,
  finalizeChallengesForDate,
} from "@/server/finalization";
import {
  getCombinedLeaderboard,
  getGameLeaderboard,
} from "@/server/leaderboards";
import { getDashboardData } from "@/server/dashboard";
import { getScoringAdminData } from "@/server/scoring-admin";
import { isAdminPlayer } from "@/lib/admin";
import { AUDIT_ACTIONS, listAuditEvents, recordAuditEvent } from "@/server/audit";
import { setPlayerRole } from "@/server/player-roles";

const DATE_KEY = "2026-11-24";
const CHALLENGE_DATE = parseDateKey(DATE_KEY);
const BASE = new Date("2026-11-24T10:00:00.000Z");
const CLOSE_NOW = new Date("2026-11-25T01:00:00.000Z");

type Challenge = Awaited<ReturnType<typeof challengeFor>>;
type Question = Challenge["questions"][number];

const playerIds: Record<string, string> = {};

async function createPlayer(handle: string): Promise<string> {
  const player = await prisma.player.create({
    data: { handle, displayName: handle.replace(/_/g, " ") },
  });
  return player.id;
}

function misspell(label: string): string {
  const chars = [...label];
  const index = Math.max(0, chars.length - 2);
  chars[index] = chars[index] === "x" ? "q" : "x";
  return chars.join("");
}

async function challengeFor(gameId: GameId) {
  const challenge = await prisma.dailyChallenge.findUnique({
    where: { gameId_challengeDate: { gameId, challengeDate: CHALLENGE_DATE } },
    include: {
      questions: {
        orderBy: { order: "asc" },
        include: { acceptedAnswers: { include: { aliases: true } }, snapshot: true },
      },
    },
  });
  if (!challenge) throw new Error(`Missing challenge for ${gameId}`);
  return challenge;
}

function sortedAnswers(question: Question) {
  return [...question.acceptedAnswers].sort((a, b) => b.priorShare - a.priorShare);
}

function answerFor(question: Question, mode: "common" | "rare" | "invalid"): string {
  if (mode === "invalid") return `zzyzx-not-valid-${question.order}`;
  const sorted = sortedAnswers(question);
  return mode === "common"
    ? sorted[0].canonicalLabel
    : sorted[sorted.length - 1].canonicalLabel;
}

async function completeChallenge(
  playerId: string,
  gameId: GameId,
  mode: "common" | "rare" | "invalid",
  startAt: Date,
) {
  const challenge = await challengeFor(gameId);
  let state = await startAttempt(playerId, DATE_KEY, gameId, startAt);

  for (let index = 0; index < SCORING.questionsPerChallenge; index += 1) {
    const question = challenge.questions[index];
    if (!question) throw new Error(`Missing question ${index}`);
    const answeredAt = new Date(startAt.getTime() + 5_000 + index * 2_000);

    state = await submitAnswer(
      playerId,
      DATE_KEY,
      gameId,
      index,
      answerFor(question, mode),
      answeredAt,
    );
    expect(state.feedback?.isCorrect).toBe(mode !== "invalid");

    state = await advanceAttempt(
      playerId,
      DATE_KEY,
      gameId,
      new Date(answeredAt.getTime() + 100),
    );
  }

  expect(state.status).toBe("COMPLETED");
  return state;
}

beforeAll(async () => {
  const databasePath = path.join(process.cwd(), "prisma", "test.db");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    fs.rmSync(`${databasePath}${suffix}`, { force: true });
  }

  execSync("npx prisma db push --skip-generate", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });

  playerIds.commonA = await createPlayer("common_a");
  playerIds.commonB = await createPlayer("common_b");
  playerIds.rareC = await createPlayer("rare_c");
  playerIds.invalidD = await createPlayer("invalid_d");
  playerIds.mechanics = await createPlayer("mechanics");
  playerIds.speller = await createPlayer("speller");
  playerIds.speller2 = await createPlayer("speller_two");
  playerIds.opsAdmin = await createPlayer("ops_admin");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("daily free-text persistence", () => {
  it("creates four open challenges with accepted answers and aliases", async () => {
    const challenges = await ensureDailyChallenges(DATE_KEY);
    expect(Object.keys(challenges).sort()).toEqual([...GAME_IDS].sort());

    for (const gameId of GAME_IDS) {
      expect(challenges[gameId].questions).toHaveLength(SCORING.questionsPerChallenge);
      expect(challenges[gameId].questionCount).toBe(7);
      expect(challenges[gameId].status).toBe("OPEN");

      for (const question of challenges[gameId].questions) {
        expect(question.acceptedAnswers.length).toBeGreaterThanOrEqual(4);
        expect(question).not.toHaveProperty("options");
        expect(question).not.toHaveProperty("correctIndex");
      }
    }

    expect(await prisma.answerAlias.count()).toBeGreaterThan(0);

    const challengeCount = await prisma.dailyChallenge.count({
      where: { challengeDate: CHALLENGE_DATE },
    });
    const questionCount = await prisma.question.count({
      where: { challenge: { challengeDate: CHALLENGE_DATE } },
    });
    expect(challengeCount).toBe(4);
    expect(questionCount).toBe(28);
  });

  it("is idempotent and shares identical questions and aliases", async () => {
    const first = await ensureDailyChallenges(DATE_KEY);
    const second = await ensureDailyChallenges(DATE_KEY);

    for (const gameId of GAME_IDS) {
      expect(second[gameId].id).toBe(first[gameId].id);
      expect(second[gameId].questions.map((question) => question.id)).toEqual(
        first[gameId].questions.map((question) => question.id),
      );
    }

    const challenge = await challengeFor("VALORANT");
    const question = challenge.questions[0];
    const answerWithAlias = question.acceptedAnswers.find(
      (answer) => answer.aliases.length > 0,
    );
    if (answerWithAlias?.aliases[0]) {
      const matched = findAcceptedAnswer(
        answerWithAlias.aliases[0].alias,
        question.acceptedAnswers,
      );
      expect(matched?.id).toBe(answerWithAlias.id);
    }
  });
});

describe("free-text gameplay and timer", () => {
  it("resumes without resetting and records invalid answers as zero", async () => {
    const first = await startAttempt(playerIds.mechanics, DATE_KEY, "CS2", BASE);
    const second = await startAttempt(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      new Date(BASE.getTime() + 1_000),
    );

    expect(first.status).toBe("IN_PROGRESS");
    expect(second.questionStartedAt).toBe(first.questionStartedAt);
    expect(second.question).not.toHaveProperty("options");
    expect(second.question?.prompt.length).toBeGreaterThan(10);

    const submissions = await prisma.challengeSubmission.count({
      where: {
        playerId: playerIds.mechanics,
        challenge: { gameId: "CS2", challengeDate: CHALLENGE_DATE },
      },
    });
    expect(submissions).toBe(1);

    const invalid = await submitAnswer(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      0,
      "Zzyzx Definitely Not A Player",
      new Date(BASE.getTime() + 5_000),
    );

    expect(invalid.feedback?.isCorrect).toBe(false);
    expect(invalid.feedback?.timedOut).toBe(false);
    expect(invalid.feedback?.points).toBe(0);
    expect(invalid.feedback?.canonicalAnswer).toBeNull();
    expect(invalid.feedback?.popularityPct).toBeNull();
    expect(invalid.score).toBe(0);

    const advanced = await advanceAttempt(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      new Date(BASE.getTime() + 6_000),
    );
    expect(advanced.currentQuestionIndex).toBe(1);
  });

  it("accepts a canonical answer and makes duplicate submission idempotent", async () => {
    const challenge = await challengeFor("CS2");
    const question = challenge.questions[1];
    const answer = answerFor(question, "common");
    const answeredAt = new Date(BASE.getTime() + 10_000);

    const state = await submitAnswer(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      1,
      `  ${answer.toUpperCase()}  `,
      answeredAt,
    );

    expect(state.feedback?.isCorrect).toBe(true);
    expect(state.feedback?.scoreStatus).toBe("PROVISIONAL");
    expect(state.feedback?.canonicalAnswer).toBe(answer);
    expect(state.feedback?.popularityPct).toBeGreaterThan(0);
    expect(state.feedback?.points).toBeGreaterThan(0);
    expect(state.score).toBe(state.feedback?.points);

    const duplicate = await submitAnswer(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      1,
      answer,
      new Date(answeredAt.getTime() + 500),
    );
    expect(duplicate.score).toBe(state.score);
    expect(duplicate.feedback).toEqual(state.feedback);

    const stored = await prisma.submissionAnswer.count({
      where: {
        questionId: question.id,
        submission: { playerId: playerIds.mechanics },
      },
    });
    expect(stored).toBe(1);

    const advanced = await advanceAttempt(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      new Date(BASE.getTime() + 12_000),
    );
    expect(advanced.currentQuestionIndex).toBe(2);
    expect(advanced.feedback).toBeNull();
  });

  it("enforces the 30-second server deadline and retains the late text", async () => {
    const current = await getPlayState(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      new Date(BASE.getTime() + 12_000),
    );
    expect(current.currentQuestionIndex).toBe(2);
    expect(current.feedback).toBeNull();

    const challenge = await challengeFor("CS2");
    const question = challenge.questions[2];
    const startedAt = current.questionStartedAt
      ? new Date(current.questionStartedAt)
      : new Date(BASE.getTime() + 12_000);

    const scoreBefore = current.score;
    const late = await submitAnswer(
      playerIds.mechanics,
      DATE_KEY,
      "CS2",
      2,
      answerFor(question, "common"),
      new Date(
        startedAt.getTime() + SCORING.timeLimitMs + SCORING.serverGraceMs + 500,
      ),
    );

    expect(late.feedback?.timedOut).toBe(true);
    expect(late.feedback?.isCorrect).toBe(false);
    expect(late.feedback?.points).toBe(0);
    expect(late.feedback?.canonicalAnswer).toBeNull();
    expect(late.feedback?.rawAnswer.length).toBeGreaterThan(0);
    expect(late.score).toBe(scoreBefore);
  });

  it("suggests a spelling fix for a near miss without recording it", async () => {
    await startAttempt(playerIds.speller, DATE_KEY, "LOL", BASE);
    const challenge = await challengeFor("LOL");
    const answer = answerFor(challenge.questions[0], "common");
    const typo = misspell(answer);
    const at = new Date(BASE.getTime() + 3_000);

    const suggestion = await suggestAnswerSpelling(
      playerIds.speller,
      DATE_KEY,
      "LOL",
      0,
      typo,
      at,
    );
    expect(suggestion?.canonicalAnswer).toBe(answer);

    // The suggestion never records an answer.
    const untouched = await getPlayState(playerIds.speller, DATE_KEY, "LOL", at);
    expect(untouched.feedback).toBeNull();
    expect(untouched.answeredCount).toBe(0);

    // Other questions, exact answers and timeouts get no hint.
    expect(
      await suggestAnswerSpelling(playerIds.speller, DATE_KEY, "LOL", 1, typo, at),
    ).toBeNull();
    expect(
      await suggestAnswerSpelling(playerIds.speller, DATE_KEY, "LOL", 0, answer, at),
    ).toBeNull();
    expect(
      await suggestAnswerSpelling(
        playerIds.speller,
        DATE_KEY,
        "LOL",
        0,
        typo,
        new Date(BASE.getTime() + SCORING.timeLimitMs + SCORING.serverGraceMs + 500),
      ),
    ).toBeNull();

    // Accepting the corrected spelling scores normally.
    const accepted = await submitAnswer(
      playerIds.speller,
      DATE_KEY,
      "LOL",
      0,
      suggestion!.canonicalAnswer,
      new Date(at.getTime() + 500),
    );
    expect(accepted.feedback?.isCorrect).toBe(true);

    // Declining the hint records the misspelling as invalid.
    await startAttempt(playerIds.speller2, DATE_KEY, "LOL", BASE);
    const declined = await submitAnswer(
      playerIds.speller2,
      DATE_KEY,
      "LOL",
      0,
      typo,
      new Date(BASE.getTime() + 4_000),
    );
    expect(declined.feedback?.isCorrect).toBe(false);
    expect(declined.feedback?.points).toBe(0);
  });
});

describe("provisional scores, finalisation and crowd fairness", () => {
  let provisionalA = 0;
  let provisionalB = 0;
  let provisionalC = 0;
  let provisionalD = 0;

  it("scores open-window answers from the fixed prior distribution", async () => {
    const a = await completeChallenge(playerIds.commonA, "VALORANT", "common", new Date(BASE.getTime() + 20_000));
    const b = await completeChallenge(playerIds.commonB, "VALORANT", "common", new Date(BASE.getTime() + 30_000));
    const c = await completeChallenge(playerIds.rareC, "VALORANT", "rare", new Date(BASE.getTime() + 40_000));
    const d = await completeChallenge(playerIds.invalidD, "VALORANT", "invalid", new Date(BASE.getTime() + 50_000));

    provisionalA = a.score;
    provisionalB = b.score;
    provisionalC = c.score;
    provisionalD = d.score;

    expect(provisionalA).toBe(provisionalB);
    expect(provisionalC).toBeGreaterThan(provisionalA);
    expect(provisionalD).toBe(0);
    expect(a.correctCount).toBe(7);
    expect(c.correctCount).toBe(7);
    expect(d.correctCount).toBe(0);
    expect(a.scoreStatus).toBe("PROVISIONAL");

    const board = await getGameLeaderboard(DATE_KEY, "VALORANT", playerIds.rareC);
    expect(board.scoreStatus).toBe("PROVISIONAL");
    expect(board.rows).toHaveLength(4);
    expect(board.rows[0].playerId).toBe(playerIds.rareC);
  });

  it("refuses to finalise while the submission window is open", async () => {
    await expect(
      finalizeChallenge(DATE_KEY, "VALORANT", { now: BASE }),
    ).rejects.toMatchObject({ code: "CHALLENGE_OPEN" });
  });

  it("finalises every question from one live crowd and rescores all players", async () => {
    const result = await finalizeChallenge(DATE_KEY, "VALORANT", {
      now: CLOSE_NOW,
      minSample: 3,
    });
    expect(result.finalized).toBe(true);
    expect(result.snapshots).toBe(7);

    const challenge = await challengeFor("VALORANT");
    expect(challenge.status).toBe("FINALIZED");
    expect(challenge.finalizedAt).not.toBeNull();

    const commonPoints = rarityScore((2 / 3) * 100);
    const rarePoints = rarityScore((1 / 3) * 100);
    expect(commonPoints).toBe(577);
    expect(rarePoints).toBe(816);

    for (const question of challenge.questions) {
      const snapshot = await prisma.questionScoringSnapshot.findUnique({
        where: { questionId: question.id },
      });
      expect(snapshot).not.toBeNull();
      expect(snapshot?.source).toBe("LIVE");
      expect(snapshot?.totalValid).toBe(3);

      const distribution = JSON.parse(snapshot!.distribution) as Array<{
        acceptedAnswerId: string;
        count: number;
        popularityPct: number;
        points: number;
      }>;
      const sorted = sortedAnswers(question);
      const common = distribution.find(
        (entry) => entry.acceptedAnswerId === sorted[0].id,
      );
      const rare = distribution.find(
        (entry) => entry.acceptedAnswerId === sorted[sorted.length - 1].id,
      );

      expect(common?.count).toBe(2);
      expect(common?.points).toBe(commonPoints);
      expect(rare?.count).toBe(1);
      expect(rare?.points).toBe(rarePoints);
      expect(distribution.reduce((sum, entry) => sum + entry.count, 0)).toBe(3);
    }

    const submissions = await prisma.challengeSubmission.findMany({
      where: {
        challenge: { gameId: "VALORANT", challengeDate: CHALLENGE_DATE },
      },
      include: { answers: true },
    });
    const byPlayer = new Map(submissions.map((submission) => [submission.playerId, submission]));

    expect(byPlayer.get(playerIds.commonA)?.finalScore).toBe(7 * commonPoints);
    expect(byPlayer.get(playerIds.commonB)?.finalScore).toBe(7 * commonPoints);
    expect(byPlayer.get(playerIds.rareC)?.finalScore).toBe(7 * rarePoints);
    expect(byPlayer.get(playerIds.invalidD)?.finalScore).toBe(0);

    const aAnswers = byPlayer.get(playerIds.commonA)!.answers;
    const bAnswers = byPlayer.get(playerIds.commonB)!.answers;
    for (const answer of aAnswers) {
      const bAnswer = bAnswers.find((entry) => entry.questionId === answer.questionId);
      expect(bAnswer?.finalPoints).toBe(answer.finalPoints);
      expect(answer.finalPoints).toBe(commonPoints);
    }
    for (const answer of byPlayer.get(playerIds.rareC)!.answers) {
      expect(answer.finalPoints).toBe(rarePoints);
    }

    const finalState = await getPlayState(
      playerIds.rareC,
      DATE_KEY,
      "VALORANT",
      CLOSE_NOW,
    );
    expect(finalState.status).toBe("COMPLETED");
    expect(finalState.scoreStatus).toBe("FINAL");
    expect(finalState.score).toBe(7 * rarePoints);
    expect(finalState.finalScore).toBe(7 * rarePoints);
    expect(finalState.review).toHaveLength(7);
    expect(finalState.review?.every((item) => item.scoreStatus === "FINAL")).toBe(true);

    const finalBoard = await getGameLeaderboard(DATE_KEY, "VALORANT", playerIds.commonA);
    expect(finalBoard.scoreStatus).toBe("FINAL");
    expect(finalBoard.isFinalized).toBe(true);
    expect(finalBoard.rows[0].playerId).toBe(playerIds.rareC);
    expect(finalBoard.rows[0].finalScore).toBe(7 * rarePoints);
    expect(finalBoard.rows[1].playerId).toBe(playerIds.commonA);
    expect(finalBoard.rows[2].playerId).toBe(playerIds.commonB);
    expect(finalBoard.rows[3].finalScore).toBe(0);
  });

  it("keeps an immutable snapshot on repeat finalisation", async () => {
    const question = (await challengeFor("VALORANT")).questions[0];
    const before = await prisma.questionScoringSnapshot.findUnique({
      where: { questionId: question.id },
    });

    const again = await finalizeChallenge(DATE_KEY, "VALORANT", {
      now: CLOSE_NOW,
      minSample: 3,
    });
    expect(again.alreadyFinalized).toBe(true);

    const after = await prisma.questionScoringSnapshot.findUnique({
      where: { questionId: question.id },
    });
    expect(after?.distribution).toBe(before?.distribution);
    expect(after?.finalizedAt.toISOString()).toBe(before?.finalizedAt.toISOString());

    const snapshotCount = await prisma.questionScoringSnapshot.count({
      where: { question: { challengeId: question.challengeId } },
    });
    expect(snapshotCount).toBe(7);
  });
});

describe("combined board after finalisation", () => {
  it("finalises all four challenges and ranks only completed runs", async () => {
    await completeChallenge(
      playerIds.rareC,
      "CS2",
      "common",
      new Date(BASE.getTime() + 3_600_000),
    );
    await completeChallenge(
      playerIds.rareC,
      "LOL",
      "common",
      new Date(BASE.getTime() + 3_700_000),
    );
    await completeChallenge(
      playerIds.rareC,
      "FOOTBALL",
      "common",
      new Date(BASE.getTime() + 3_800_000),
    );

    const finalized = await finalizeChallengesForDate(DATE_KEY, { now: CLOSE_NOW });
    expect(finalized).toBe(3);

    for (const gameId of GAME_IDS) {
      const challenge = await challengeFor(gameId);
      expect(challenge.status).toBe("FINALIZED");
    }

    // Only one valid live player answered CS2/LoL/Football; the configured
    // minimum sample is 10, so those snapshots fall back to historical priors.
    for (const gameId of ["CS2", "LOL", "FOOTBALL"] as GameId[]) {
      const challenge = await challengeFor(gameId);
      const snapshots = await prisma.questionScoringSnapshot.findMany({
        where: { question: { challengeId: challenge.id } },
      });
      expect(snapshots).toHaveLength(7);
      expect(snapshots.every((snapshot) => snapshot.source === "PRIOR")).toBe(true);
    }

    const combined = await getCombinedLeaderboard(DATE_KEY, playerIds.rareC);
    expect(combined.scoreStatus).toBe("FINAL");
    expect(combined.isFinalized).toBe(true);

    const champion = combined.rows.find((row) => row.playerId === playerIds.rareC);
    expect(champion?.completedCount).toBe(4);
    expect(champion?.totalQuestions).toBe(28);
    expect(champion?.rank).toBe(1);

    const championSubmissions = await prisma.challengeSubmission.findMany({
      where: { playerId: playerIds.rareC, status: "COMPLETED" },
    });
    expect(championSubmissions).toHaveLength(4);
    expect(championSubmissions.every((submission) => submission.finalScore !== null)).toBe(true);
    expect(champion?.score).toBe(
      championSubmissions.reduce(
        (sum, submission) => sum + (submission.finalScore ?? 0),
        0,
      ),
    );

    const oneGame = combined.rows.find((row) => row.playerId === playerIds.commonA);
    expect(oneGame?.completedCount).toBe(1);
    expect(oneGame?.totalQuestions).toBe(7);

    const incomplete = await prisma.challengeSubmission.findMany({
      where: { playerId: playerIds.mechanics, status: "IN_PROGRESS" },
    });
    expect(incomplete).toHaveLength(1);
    expect(combined.rows.some((row) => row.playerId === playerIds.mechanics)).toBe(false);
  });

  it("serves final dashboard cards and remains independent per game", async () => {
    const dashboard = await getDashboardData(playerIds.rareC, DATE_KEY, CLOSE_NOW);
    expect(dashboard.cards).toHaveLength(4);
    expect(dashboard.cards.every((card) => card.isFinalized)).toBe(true);
    expect(dashboard.cards.every((card) => card.scoreStatus === "FINAL")).toBe(true);
    expect(dashboard.combined.completedCount).toBe(4);
    expect(dashboard.combined.allCompleted).toBe(true);
    expect(dashboard.combined.allFinalized).toBe(true);
    expect(dashboard.combined.scoreStatus).toBe("FINAL");
    expect(dashboard.combined.totalScore).toBe(
      dashboard.cards.reduce((sum, card) => sum + card.score, 0),
    );

    const aDashboard = await getDashboardData(playerIds.commonA, DATE_KEY, CLOSE_NOW);
    const valorantCard = aDashboard.cards.find((card) => card.game.id === "VALORANT");
    const cs2Card = aDashboard.cards.find((card) => card.game.id === "CS2");
    expect(valorantCard?.status).toBe("COMPLETED");
    expect(valorantCard?.finalScore).toBe(7 * rarityScore((2 / 3) * 100));
    expect(cs2Card?.status).toBe("NOT_STARTED");
    expect(aDashboard.combined.completedCount).toBe(1);
  });
});

describe("scoring admin", () => {
  it("reports live samples, prior fallbacks and immutable snapshots", async () => {
    const data = await getScoringAdminData(DATE_KEY, CLOSE_NOW);
    expect(data.challenges).toHaveLength(4);
    expect(data.totals.questions).toBe(28);
    expect(data.totals.snapshotted).toBe(28);
    expect(data.totals.finalizedChallenges).toBe(4);
    expect(data.totals.liveValid).toBeGreaterThan(0);

    const valorant = data.challenges.find(
      (challenge) => challenge.gameId === "VALORANT",
    );
    expect(valorant?.status).toBe("FINALIZED");
    expect(valorant?.liveSourceCount).toBe(7);
    expect(valorant?.snapshotCount).toBe(7);

    const first = valorant!.questions[0];
    expect(first.source).toBe("LIVE");
    expect(first.isProjected).toBe(false);
    expect(first.snapshot).toMatchObject({
      source: "LIVE",
      totalValid: 3,
      scoringVersion: SCORING.scoringVersion,
    });
    expect(first.answers.reduce((sum, answer) => sum + answer.count, 0)).toBe(3);
    expect(first.answers.some((answer) => answer.count === 2)).toBe(true);
    expect(first.answers.some((answer) => answer.count === 1)).toBe(true);

    for (const gameId of ["CS2", "LOL", "FOOTBALL"] as GameId[]) {
      const challenge = data.challenges.find((entry) => entry.gameId === gameId);
      expect(challenge?.priorSourceCount).toBe(7);
      expect(challenge?.questions.every((question) => question.source === "PRIOR")).toBe(
        true,
      );
      expect(challenge?.questions.every((question) => question.snapshot !== null)).toBe(
        true,
      );
    }
  });

  it("shows an open date as a prior projection with no snapshots", async () => {
    const data = await getScoringAdminData(
      "2026-11-25",
      new Date("2026-11-25T01:00:00.000Z"),
    );
    expect(data.isClosed).toBe(false);
    expect(data.totals.liveValid).toBe(0);
    expect(data.totals.snapshotted).toBe(0);
    expect(data.totals.priorSource).toBe(28);
    expect(data.challenges.every((challenge) => challenge.status === "OPEN")).toBe(true);
    expect(
      data.challenges.every((challenge) =>
        challenge.questions.every((question) => question.isProjected),
      ),
    ).toBe(true);
  });
});

describe("role-based admin access and audit log", () => {
  it("denies admin access to the default player role", async () => {
    const player = await prisma.player.findUniqueOrThrow({
      where: { id: playerIds.opsAdmin },
    });
    expect(player.role).toBe("PLAYER");
    expect(isAdminPlayer(player)).toBe(false);
  });

  it("grants and revokes admin roles with an audit entry for each change", async () => {
    const grantedAt = new Date("2026-11-24T12:00:00.000Z");
    const grant = await setPlayerRole({
      handle: "OPS_ADMIN",
      role: "ADMIN",
      reason: "integration test grant",
      now: grantedAt,
    });
    expect(grant.changed).toBe(true);
    expect(grant.player.role).toBe("ADMIN");

    const stored = await prisma.player.findUniqueOrThrow({
      where: { id: playerIds.opsAdmin },
    });
    expect(isAdminPlayer(stored)).toBe(true);

    const grantAudit = await prisma.auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.roleGrant, target: "ops_admin" },
      orderBy: { createdAt: "desc" },
    });
    expect(grantAudit?.actorHandle).toBe("system");
    expect(JSON.parse(grantAudit!.metadata!)).toMatchObject({
      previousRole: "PLAYER",
      newRole: "ADMIN",
      reason: "integration test grant",
    });

    const noop = await setPlayerRole({ handle: "ops_admin", role: "ADMIN" });
    expect(noop.changed).toBe(false);
    expect(
      await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.roleGrant } }),
    ).toBe(1);

    const actor = await prisma.player.findUniqueOrThrow({
      where: { id: playerIds.mechanics },
    });
    const revoke = await setPlayerRole({
      handle: "ops_admin",
      role: "PLAYER",
      actor: { id: actor.id, handle: actor.handle },
      reason: "integration test revoke",
      now: new Date("2026-11-24T12:02:00.000Z"),
    });
    expect(revoke.changed).toBe(true);
    expect(revoke.player.role).toBe("PLAYER");

    const revokeAudit = await prisma.auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.roleRevoke, target: "ops_admin" },
      orderBy: { createdAt: "desc" },
    });
    expect(revokeAudit?.actorHandle).toBe("mechanics");
    expect(JSON.parse(revokeAudit!.metadata!)).toMatchObject({
      previousRole: "ADMIN",
      newRole: "PLAYER",
    });
  });

  it("records scoring views and exposes the newest events first", async () => {
    await recordAuditEvent({
      actorId: playerIds.opsAdmin,
      actorHandle: "ops_admin",
      action: AUDIT_ACTIONS.scoringView,
      target: DATE_KEY,
      metadata: { path: "/admin/scoring" },
      at: new Date("2026-11-24T12:05:00.000Z"),
    });

    const events = await listAuditEvents(10);
    expect(events).toHaveLength(3);
    expect(events[0].action).toBe(AUDIT_ACTIONS.scoringView);
    expect(events[0].actorHandle).toBe("ops_admin");
    expect(events[0].target).toBe(DATE_KEY);
    expect(JSON.parse(events[0].metadata!)).toEqual({ path: "/admin/scoring" });
  });
});

describe("closed-window enforcement", () => {
  it("finalises past open dates when the current dashboard is visited", async () => {
    const pastDateKey = "2026-11-23";
    await ensureDailyChallenges(pastDateKey);

    await getDashboardData(
      playerIds.mechanics,
      "2026-11-25",
      new Date("2026-11-25T01:00:00.000Z"),
    );

    const finalised = await prisma.dailyChallenge.findMany({
      where: { challengeDate: parseDateKey(pastDateKey) },
      select: { gameId: true, status: true },
    });
    expect(finalised).toHaveLength(GAME_IDS.length);
    expect(finalised.map((challenge) => challenge.gameId).sort()).toEqual(
      [...GAME_IDS].sort(),
    );
    expect(finalised.every((challenge) => challenge.status === "FINALIZED")).toBe(true);
  });

  it("rejects a late submission and a new attempt", async () => {
    const late = await submitAnswer(
      playerIds.commonA,
      DATE_KEY,
      "VALORANT",
      0,
      "Cristiano Ronaldo",
      CLOSE_NOW,
    ).catch((error: unknown) => error);
    expect(late).toMatchObject({ code: "CHALLENGE_CLOSED" });

    const closedStart = await startAttempt(
      playerIds.commonB,
      DATE_KEY,
      "FOOTBALL",
      CLOSE_NOW,
    ).catch((error: unknown) => error);
    expect(closedStart).toMatchObject({ code: "CHALLENGE_CLOSED" });
  });
});
