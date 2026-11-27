import {
  GAMES,
  GAME_IDS,
  MAX_COMBINED_SCORE,
  scoringFor,
  type GameId,
} from "@/lib/games";
import {
  currentDateKey,
  isChallengeClosed,
  isFutureDateKey,
  parseDateKey,
} from "@/lib/dates";
import { prisma } from "@/lib/db";
import type {
  CombinedLeaderboard,
  CombinedLeaderboardRow,
  GameLeaderboard,
  GameLeaderboardRow,
  LeaderboardPayload,
} from "@/lib/types";
import { ensureDailyChallenges } from "@/server/challenges";
import {
  finalizeChallengesForDate,
  finalizeDueChallenges,
} from "@/server/finalization";
import { ServiceError } from "@/server/errors";

export const COMBINED_RULE =
  "The combined OUTLIER leaderboard counts only completed challenges. " +
  "An incomplete challenge contributes zero and is not counted. During the open window, " +
  "scores are provisional and use the fixed historical crowd; after 00:00 UTC every player " +
  "is rescored from the same final crowd distribution. Only players with at least one " +
  "completed challenge are ranked.";

const playerSelect = {
  select: { id: true, handle: true, displayName: true },
} as const;

function effectiveScore(finalScore: number | null, provisionalScore: number): number {
  return finalScore ?? provisionalScore;
}

interface GameSubmission {
  playerId: string;
  provisionalScore: number;
  finalScore: number | null;
  correctCount: number;
  startedAt: Date;
  completedAt: Date | null;
  player: { id: string; handle: string; displayName: string };
}

function sortGameSubmissions<T extends GameSubmission>(submissions: T[]): T[] {
  return [...submissions].sort(
    (a, b) =>
      effectiveScore(b.finalScore, b.provisionalScore) -
        effectiveScore(a.finalScore, a.provisionalScore) ||
      b.correctCount - a.correctCount ||
      a.player.displayName.toLowerCase().localeCompare(b.player.displayName.toLowerCase()) ||
      a.playerId.localeCompare(b.playerId),
  );
}

export async function getGameLeaderboard(
  dateKey: string,
  gameId: GameId,
  currentPlayerId: string,
  limit = 50,
): Promise<GameLeaderboard> {
  await ensureDailyChallenges(dateKey);
  const challenge = await prisma.dailyChallenge.findUnique({
    where: {
      gameId_challengeDate: { gameId, challengeDate: parseDateKey(dateKey) },
    },
    select: { status: true },
  });

  const submissions = await prisma.challengeSubmission.findMany({
    where: {
      status: "COMPLETED",
      challenge: { gameId, challengeDate: parseDateKey(dateKey) },
    },
    include: { player: playerSelect },
  });

  const sorted = sortGameSubmissions(submissions);
  const allRows: GameLeaderboardRow[] = sorted.map((submission, index) => ({
    rank: index + 1,
    playerId: submission.playerId,
    handle: submission.player.handle,
    displayName: submission.player.displayName,
    score: effectiveScore(submission.finalScore, submission.provisionalScore),
    provisionalScore: submission.provisionalScore,
    finalScore: submission.finalScore,
    correctCount: submission.correctCount,
    totalQuestions: scoringFor(gameId).questionsPerChallenge,
    timeMs:
      submission.completedAt && submission.startedAt
        ? Math.max(0, submission.completedAt.getTime() - submission.startedAt.getTime())
        : null,
    isCurrentPlayer: submission.playerId === currentPlayerId,
  }));

  const finalized = challenge?.status === "FINALIZED";

  return {
    game: GAMES[gameId],
    dateKey,
    rows: allRows.slice(0, Math.max(1, limit)),
    currentPlayerRank: allRows.find((row) => row.isCurrentPlayer)?.rank ?? null,
    totalPlayers: allRows.length,
    scoreStatus: finalized ? "FINAL" : "PROVISIONAL",
    isFinalized: finalized,
  };
}

export async function getCombinedLeaderboard(
  dateKey: string,
  currentPlayerId: string,
  limit = 50,
): Promise<CombinedLeaderboard> {
  const challengeDate = parseDateKey(dateKey);
  const challenges = await prisma.dailyChallenge.findMany({
    where: { challengeDate },
    select: { gameId: true, status: true },
  });
  const allFinalized =
    challenges.length === GAME_IDS.length &&
    challenges.every((challenge) => challenge.status === "FINALIZED");

  const submissions = await prisma.challengeSubmission.findMany({
    where: {
      status: "COMPLETED",
      challenge: { challengeDate },
    },
    include: {
      player: playerSelect,
      challenge: { select: { gameId: true } },
    },
  });

  interface Aggregate {
    playerId: string;
    handle: string;
    displayName: string;
    score: number;
    correctCount: number;
    completedCount: number;
    totalQuestions: number;
  }

  const byPlayer = new Map<string, Aggregate>();
  for (const submission of submissions) {
    const existing = byPlayer.get(submission.playerId) ?? {
      playerId: submission.playerId,
      handle: submission.player.handle,
      displayName: submission.player.displayName,
      score: 0,
      correctCount: 0,
      completedCount: 0,
      totalQuestions: 0,
    };
    existing.score += effectiveScore(submission.finalScore, submission.provisionalScore);
    existing.correctCount += submission.correctCount;
    existing.completedCount += 1;
    existing.totalQuestions += scoringFor(
      submission.challenge.gameId as GameId,
    ).questionsPerChallenge;
    byPlayer.set(submission.playerId, existing);
  }

  const sorted = [...byPlayer.values()].sort(
    (a, b) =>
      b.score - a.score ||
      b.correctCount - a.correctCount ||
      b.completedCount - a.completedCount ||
      a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase()) ||
      a.playerId.localeCompare(b.playerId),
  );

  const allRows: CombinedLeaderboardRow[] = sorted.map((entry, index) => ({
    rank: index + 1,
    playerId: entry.playerId,
    handle: entry.handle,
    displayName: entry.displayName,
    score: entry.score,
    correctCount: entry.correctCount,
    totalQuestions: entry.totalQuestions,
    completedCount: entry.completedCount,
    totalGames: GAME_IDS.length,
    isCurrentPlayer: entry.playerId === currentPlayerId,
  }));

  const current = allRows.find((row) => row.isCurrentPlayer) ?? null;

  return {
    dateKey,
    rows: allRows.slice(0, Math.max(1, limit)),
    currentPlayerRank: current?.rank ?? null,
    totalPlayers: allRows.length,
    completedCount: current?.completedCount ?? 0,
    totalGames: GAME_IDS.length,
    maxScore: MAX_COMBINED_SCORE,
    rule: COMBINED_RULE,
    scoreStatus: allFinalized ? "FINAL" : "PROVISIONAL",
    isFinalized: allFinalized,
  };
}

/** Rank lookup used by the play screen; uses the same tie-breaks as the board. */
export async function getGameRank(
  dateKey: string,
  gameId: GameId,
  playerId: string,
): Promise<number | null> {
  const challengeDate = parseDateKey(dateKey);
  const submissions = await prisma.challengeSubmission.findMany({
    where: {
      status: "COMPLETED",
      challenge: { gameId, challengeDate },
    },
    include: { player: playerSelect },
  });

  if (!submissions.some((submission) => submission.playerId === playerId)) {
    return null;
  }

  const sorted = sortGameSubmissions(submissions);
  const index = sorted.findIndex((submission) => submission.playerId === playerId);
  return index >= 0 ? index + 1 : null;
}

export async function getLeaderboardPayload(
  dateKey: string,
  currentPlayerId: string,
  now: Date = new Date(),
): Promise<LeaderboardPayload> {
  if (isFutureDateKey(dateKey, now)) {
    throw new ServiceError("FUTURE_DATE", 400, "That arena day has not started yet.");
  }

  await ensureDailyChallenges(dateKey);
  if (isChallengeClosed(dateKey, now)) {
    await finalizeChallengesForDate(dateKey, { now });
  } else {
    await finalizeDueChallenges(now);
  }

  const games = {} as Record<GameId, GameLeaderboard>;
  await Promise.all(
    GAME_IDS.map(async (gameId) => {
      games[gameId] = await getGameLeaderboard(dateKey, gameId, currentPlayerId);
    }),
  );

  const combined = await getCombinedLeaderboard(dateKey, currentPlayerId);

  return {
    dateKey,
    isToday: dateKey === currentDateKey(now),
    combined,
    games,
  };
}
