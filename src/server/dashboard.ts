import {
  GAMES,
  GAME_IDS,
  MAX_COMBINED_SCORE,
  maxChallengeScoreFor,
  scoringFor,
} from "@/lib/games";
import {
  isChallengeClosed,
  isFutureDateKey,
} from "@/lib/dates";
import { prisma } from "@/lib/db";
import type { ChallengeCard, CombinedSummary } from "@/lib/types";
import { ensureDailyChallenges } from "@/server/challenges";
import {
  finalizeChallengesForDate,
  finalizeDueChallenges,
} from "@/server/finalization";
import { getCombinedLeaderboard, getGameLeaderboard } from "@/server/leaderboards";
import { ServiceError } from "@/server/errors";

export interface DashboardData {
  dateKey: string;
  cards: ChallengeCard[];
  combined: CombinedSummary;
}

export async function getDashboardData(
  playerId: string,
  dateKey: string,
  now: Date = new Date(),
): Promise<DashboardData> {
  if (isFutureDateKey(dateKey, now)) {
    throw new ServiceError("FUTURE_DATE", 400, "That arena day has not started yet.");
  }

  const challenges = await ensureDailyChallenges(dateKey);
  if (isChallengeClosed(dateKey, now)) {
    await finalizeChallengesForDate(dateKey, { now });
  } else {
    // Any dashboard visit after the UTC rollover closes out older arenas too.
    await finalizeDueChallenges(now);
  }

  const refreshed = await ensureDailyChallenges(dateKey);
  const challengeIds = GAME_IDS.map((gameId) => refreshed[gameId].id);

  const submissions = await prisma.challengeSubmission.findMany({
    where: { playerId, challengeId: { in: challengeIds } },
    include: { _count: { select: { answers: true } } },
  });

  const [combined, ...gameLeaderboards] = await Promise.all([
    getCombinedLeaderboard(dateKey, playerId),
    ...GAME_IDS.map((gameId) => getGameLeaderboard(dateKey, gameId, playerId)),
  ]);

  const cards: ChallengeCard[] = GAME_IDS.map((gameId, index) => {
    const challenge = refreshed[gameId];
    const submission = submissions.find((entry) => entry.challengeId === challenge.id);
    const config = scoringFor(gameId);
    const finalized = challenge.status === "FINALIZED";
    const score = finalized
      ? (submission?.finalScore ?? submission?.provisionalScore ?? 0)
      : (submission?.provisionalScore ?? 0);

    return {
      game: GAMES[gameId],
      dateKey,
      status: (submission?.status as ChallengeCard["status"]) ?? "NOT_STARTED",
      score,
      provisionalScore: submission?.provisionalScore ?? 0,
      finalScore: submission?.finalScore ?? null,
      scoreStatus: finalized ? "FINAL" : "PROVISIONAL",
      isFinalized: finalized,
      correctCount: submission?.correctCount ?? 0,
      totalQuestions: config.questionsPerChallenge,
      rank: gameLeaderboards[index]?.currentPlayerRank ?? null,
      maxScore: maxChallengeScoreFor(config),
      currentQuestionIndex: submission?.currentQuestionIndex ?? 0,
      answeredCount: submission?._count.answers ?? 0,
    };
  });

  const completedSubmissions = submissions.filter(
    (submission) => submission.status === "COMPLETED",
  );
  const completedCount = completedSubmissions.length;
  const finalizedCount = GAME_IDS.filter(
    (gameId) => refreshed[gameId].status === "FINALIZED",
  ).length;
  const allFinalized = finalizedCount === GAME_IDS.length;
  const totalScore = completedSubmissions.reduce(
    (sum, submission) => sum + (submission.finalScore ?? submission.provisionalScore),
    0,
  );
  const provisionalScore = completedSubmissions.reduce(
    (sum, submission) => sum + submission.provisionalScore,
    0,
  );
  const totalCorrect = completedSubmissions.reduce(
    (sum, submission) => sum + submission.correctCount,
    0,
  );

  const combinedSummary: CombinedSummary = {
    dateKey,
    completedCount,
    finalizedCount,
    totalGames: GAME_IDS.length,
    allCompleted: completedCount === GAME_IDS.length,
    allFinalized,
    totalScore,
    provisionalScore,
    scoreStatus: allFinalized ? "FINAL" : "PROVISIONAL",
    totalCorrect,
    totalQuestions: GAME_IDS.reduce(
      (sum, gameId) => sum + scoringFor(gameId).questionsPerChallenge,
      0,
    ),
    maxScore: MAX_COMBINED_SCORE,
    rank: combined.currentPlayerRank,
  };

  return { dateKey, cards, combined: combinedSummary };
}
