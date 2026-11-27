import type { GameMeta, GameId } from "@/lib/games";
import { GAMES, GAME_IDS, scoringFor } from "@/lib/games";
import { isChallengeClosed, parseDateKey } from "@/lib/dates";
import { normalizedPriorShares } from "@/lib/answers";
import { prisma } from "@/lib/db";
import { rarityScore } from "@/lib/scoring";
import { ensureDailyChallenges } from "@/server/challenges";
import { parseDistribution, type SnapshotEntry } from "@/server/finalization";

export type ScoringSource = "LIVE" | "PRIOR";

export interface AdminAnswerRow {
  acceptedAnswerId: string;
  canonicalLabel: string;
  count: number;
  liveCount: number;
  priorSharePct: number;
  popularityPct: number;
  points: number;
}

export interface AdminQuestionSnapshot {
  source: ScoringSource;
  totalValid: number;
  scoringVersion: string;
  finalizedAt: string;
}

export interface AdminQuestion {
  index: number;
  prompt: string;
  category: string;
  era: string;
  liveValid: number;
  minSample: number;
  source: ScoringSource;
  isProjected: boolean;
  snapshot: AdminQuestionSnapshot | null;
  answers: AdminAnswerRow[];
}

export interface AdminChallenge {
  gameId: GameId;
  game: GameMeta;
  status: "OPEN" | "FINALIZED";
  finalizedAt: string | null;
  questionCount: number;
  liveValid: number;
  snapshotCount: number;
  liveSourceCount: number;
  priorSourceCount: number;
  questions: AdminQuestion[];
}

export interface AdminScoringData {
  dateKey: string;
  isClosed: boolean;
  challenges: AdminChallenge[];
  totals: {
    questions: number;
    snapshotted: number;
    liveValid: number;
    liveSource: number;
    priorSource: number;
    finalizedChallenges: number;
  };
}

function sourceOf(value: string): ScoringSource {
  return value === "LIVE" ? "LIVE" : "PRIOR";
}

/**
 * Read-only scoring inspection for operators. This uses the same prior
 * normalisation and rarity calculation as finalisation, and reads immutable
 * snapshot rows when they exist. For still-open questions, the distribution is
 * the projection that would be written if the challenge closed now; it is not
 * a snapshot and may change as more answers arrive.
 */
export async function getScoringAdminData(
  dateKey: string,
  now: Date = new Date(),
): Promise<AdminScoringData> {
  await ensureDailyChallenges(dateKey);
  const challengeDate = parseDateKey(dateKey);

  const challenges = await prisma.dailyChallenge.findMany({
    where: {
      challengeDate,
      gameId: { in: [...GAME_IDS] },
    },
    include: {
      questions: {
        orderBy: { order: "asc" },
        include: {
          acceptedAnswers: true,
          snapshot: true,
        },
      },
    },
  });

  const byGame = new Map(challenges.map((challenge) => [challenge.gameId, challenge]));
  const questionIds = challenges.flatMap((challenge) =>
    challenge.questions.map((question) => question.id),
  );

  const grouped = await prisma.submissionAnswer.groupBy({
    by: ["questionId", "acceptedAnswerId"],
    where: {
      questionId: { in: questionIds },
      isCorrect: true,
      acceptedAnswerId: { not: null },
    },
    _count: { _all: true },
  });

  const liveCounts = new Map<string, number>();
  for (const row of grouped) {
    if (row.acceptedAnswerId) {
      liveCounts.set(`${row.questionId}:${row.acceptedAnswerId}`, row._count._all);
    }
  }

  const resultChallenges: AdminChallenge[] = GAME_IDS.map((gameId) => {
    const challenge = byGame.get(gameId);
    if (!challenge) {
      throw new Error(`Missing ${gameId} challenge for ${dateKey}`);
    }

    const config = scoringFor(gameId);
    let liveValid = 0;
    let snapshotCount = 0;
    let liveSourceCount = 0;
    let priorSourceCount = 0;

    const questions: AdminQuestion[] = challenge.questions.map((question, index) => {
      const counts = new Map<string, number>();
      for (const answer of question.acceptedAnswers) {
        const count = liveCounts.get(`${question.id}:${answer.id}`) ?? 0;
        counts.set(answer.id, count);
        liveValid += count;
      }

      const totalValid = [...counts.values()].reduce((sum, count) => sum + count, 0);
      const priorShares = normalizedPriorShares(question.acceptedAnswers);
      const snapshotRows: SnapshotEntry[] | null = question.snapshot
        ? parseDistribution(question.snapshot.distribution)
        : null;
      const useLive = totalValid >= config.minFinalSample && totalValid > 0;
      const source = snapshotRows
        ? sourceOf(question.snapshot!.source)
        : useLive
          ? "LIVE"
          : "PRIOR";

      const distribution: SnapshotEntry[] =
        snapshotRows ??
        question.acceptedAnswers.map((answer, answerIndex) => {
          const count = counts.get(answer.id) ?? 0;
          const popularityPct = useLive
            ? (count / totalValid) * 100
            : priorShares[answerIndex] * 100;
          return {
            acceptedAnswerId: answer.id,
            canonicalLabel: answer.canonicalLabel,
            count,
            popularityPct: Math.round(popularityPct * 10_000) / 10_000,
            points: rarityScore(popularityPct, config),
          };
        });

      const distributionById = new Map(
        distribution.map((entry) => [entry.acceptedAnswerId, entry]),
      );

      if (question.snapshot) snapshotCount += 1;
      if (source === "LIVE") liveSourceCount += 1;
      else priorSourceCount += 1;

      return {
        index,
        prompt: question.prompt,
        category: question.category,
        era: question.era,
        liveValid: totalValid,
        minSample: config.minFinalSample,
        source,
        isProjected: question.snapshot === null,
        snapshot: question.snapshot
          ? {
              source: sourceOf(question.snapshot.source),
              totalValid: question.snapshot.totalValid,
              scoringVersion: question.snapshot.scoringVersion,
              finalizedAt: question.snapshot.finalizedAt.toISOString(),
            }
          : null,
        answers: question.acceptedAnswers.map((answer, answerIndex) => {
          const entry = distributionById.get(answer.id);
          return {
            acceptedAnswerId: answer.id,
            canonicalLabel: answer.canonicalLabel,
            count: entry?.count ?? 0,
            liveCount: counts.get(answer.id) ?? 0,
            priorSharePct: priorShares[answerIndex] * 100,
            popularityPct: entry?.popularityPct ?? 0,
            points: entry?.points ?? 0,
          };
        }),
      };
    });

    return {
      gameId,
      game: GAMES[gameId],
      status: challenge.status === "FINALIZED" ? "FINALIZED" : "OPEN",
      finalizedAt: challenge.finalizedAt?.toISOString() ?? null,
      questionCount: questions.length,
      liveValid,
      snapshotCount,
      liveSourceCount,
      priorSourceCount,
      questions,
    };
  });

  return {
    dateKey,
    isClosed: isChallengeClosed(dateKey, now),
    challenges: resultChallenges,
    totals: {
      questions: resultChallenges.reduce(
        (sum, challenge) => sum + challenge.questionCount,
        0,
      ),
      snapshotted: resultChallenges.reduce(
        (sum, challenge) => sum + challenge.snapshotCount,
        0,
      ),
      liveValid: resultChallenges.reduce(
        (sum, challenge) => sum + challenge.liveValid,
        0,
      ),
      liveSource: resultChallenges.reduce(
        (sum, challenge) => sum + challenge.liveSourceCount,
        0,
      ),
      priorSource: resultChallenges.reduce(
        (sum, challenge) => sum + challenge.priorSourceCount,
        0,
      ),
      finalizedChallenges: resultChallenges.filter(
        (challenge) => challenge.status === "FINALIZED",
      ).length,
    },
  };
}
