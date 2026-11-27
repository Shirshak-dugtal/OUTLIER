import type { Prisma } from "@prisma/client";
import { GAME_IDS, scoringFor, type GameId } from "@/lib/games";
import { currentDateKey, isChallengeClosed, parseDateKey } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { normalizedPriorShares, type MatchableAcceptedAnswer } from "@/lib/answers";
import { rarityScore } from "@/lib/scoring";
import { ServiceError } from "@/server/errors";
import { ensureDailyChallenges } from "@/server/challenges";

export interface SnapshotEntry {
  acceptedAnswerId: string;
  canonicalLabel: string;
  count: number;
  popularityPct: number;
  points: number;
}

export interface FinalizeOptions {
  now?: Date;
  /** Test/ops override; production uses the per-game config. */
  minSample?: number;
  /** Bypass the closed-window guard. Used by integration tests and ops. */
  force?: boolean;
}

export interface FinalizeResult {
  finalized: boolean;
  alreadyFinalized: boolean;
  snapshots: number;
}

export function parseDistribution(value: string): SnapshotEntry[] {
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error("Malformed scoring snapshot");
  }
  return parsed as SnapshotEntry[];
}

/**
 * Calculate and persist one immutable crowd distribution per question, then
 * rescore every submission from those same distributions.
 *
 * During the open window, answers already carry prior-based provisional
 * scores. Finalisation never uses submission time, answer order or who
 * answered first; it uses only the valid-answer counts for each question.
 */
export async function finalizeChallenge(
  dateKey: string,
  gameId: GameId,
  options: FinalizeOptions = {},
): Promise<FinalizeResult> {
  const now = options.now ?? new Date();
  const config = scoringFor(gameId);
  const minSample = options.minSample ?? config.minFinalSample;

  if (!options.force && !isChallengeClosed(dateKey, now)) {
    throw new ServiceError(
      "CHALLENGE_OPEN",
      409,
      "Final scores are only calculated after the 00:00 UTC submission window closes.",
    );
  }

  await ensureDailyChallenges(dateKey);
  const challengeDate = parseDateKey(dateKey);

  return prisma.$transaction(
    async (tx) => {
      const challenge = await tx.dailyChallenge.findUnique({
        where: { gameId_challengeDate: { gameId, challengeDate } },
        include: {
          questions: {
            orderBy: { order: "asc" },
            include: {
              acceptedAnswers: { include: { aliases: true } },
              snapshot: true,
            },
          },
        },
      });

      if (!challenge) {
        throw new ServiceError("NOT_FOUND", 404, "Daily challenge not found.");
      }
      if (challenge.status === "FINALIZED") {
        return { finalized: true, alreadyFinalized: true, snapshots: 0 };
      }

      let snapshotCount = 0;

      for (const question of challenge.questions) {
        let distribution: SnapshotEntry[];
        let source: string;
        let totalValid: number;

        if (question.snapshot) {
          distribution = parseDistribution(question.snapshot.distribution);
          source = question.snapshot.source;
          totalValid = question.snapshot.totalValid;
        } else {
          const grouped = await tx.submissionAnswer.groupBy({
            by: ["acceptedAnswerId"],
            where: {
              questionId: question.id,
              isCorrect: true,
              acceptedAnswerId: { not: null },
            },
            _count: { _all: true },
          });

          const counts = new Map<string, number>();
          for (const row of grouped) {
            if (row.acceptedAnswerId) {
              counts.set(row.acceptedAnswerId, row._count._all);
            }
          }

          totalValid = grouped.reduce((sum, row) => sum + row._count._all, 0);
          const useLive = totalValid >= minSample && totalValid > 0;
          const priorShares = normalizedPriorShares(
            question.acceptedAnswers as MatchableAcceptedAnswer[],
          );

          distribution = question.acceptedAnswers.map((answer, index) => {
            const count = counts.get(answer.id) ?? 0;
            const popularityPct = useLive
              ? (count / totalValid) * 100
              : priorShares[index] * 100;
            return {
              acceptedAnswerId: answer.id,
              canonicalLabel: answer.canonicalLabel,
              count,
              popularityPct: Math.round(popularityPct * 10_000) / 10_000,
              points: rarityScore(popularityPct, config),
            };
          });
          source = useLive ? "LIVE" : "PRIOR";

          await tx.questionScoringSnapshot.create({
            data: {
              questionId: question.id,
              source,
              totalValid,
              distribution: JSON.stringify(distribution),
              scoringVersion: config.scoringVersion,
              finalizedAt: now,
            },
          });
          snapshotCount += 1;
        }

        // Reset the question's answers, then apply this one distribution to
        // every player who submitted the same accepted answer.
        await tx.submissionAnswer.updateMany({
          where: { questionId: question.id },
          data: {
            finalPoints: 0,
            finalPopularityPct: null,
            popularityCount: null,
          },
        });

        for (const entry of distribution) {
          await tx.submissionAnswer.updateMany({
            where: {
              questionId: question.id,
              acceptedAnswerId: entry.acceptedAnswerId,
              isCorrect: true,
            },
            data: {
              finalPoints: entry.points,
              finalPopularityPct: entry.popularityPct,
              popularityCount: entry.count,
            },
          });
        }
      }

      const submissions = await tx.challengeSubmission.findMany({
        where: { challengeId: challenge.id },
        select: {
          id: true,
          answers: { select: { finalPoints: true } },
        },
      });

      for (const submission of submissions) {
        const finalScore = submission.answers.reduce(
          (sum, answer) => sum + (answer.finalPoints ?? 0),
          0,
        );
        await tx.challengeSubmission.update({
          where: { id: submission.id },
          data: {
            finalScore,
            scoringVersion: config.scoringVersion,
          },
        });
      }

      await tx.dailyChallenge.update({
        where: { id: challenge.id },
        data: { status: "FINALIZED", finalizedAt: now },
      });

      return { finalized: true, alreadyFinalized: false, snapshots: snapshotCount };
    },
    { maxWait: 10_000, timeout: 30_000 },
  );
}

/** Finalise all four challenges for a closed date. */
export async function finalizeChallengesForDate(
  dateKey: string,
  options: FinalizeOptions = {},
): Promise<number> {
  const now = options.now ?? new Date();
  if (!options.force && !isChallengeClosed(dateKey, now)) {
    return 0;
  }

  await ensureDailyChallenges(dateKey);
  let count = 0;
  for (const gameId of GAME_IDS) {
    const result = await finalizeChallenge(dateKey, gameId, { ...options, now });
    if (result.finalized && !result.alreadyFinalized) count += 1;
  }
  return count;
}

/**
 * Lazily finalise any past, still-open challenge. Called by archive reads and
 * available to an operational scheduler through `npm run finalize`.
 */
export async function finalizeDueChallenges(now: Date = new Date()): Promise<number> {
  const today = parseDateKey(currentDateKey(now));
  const due = await prisma.dailyChallenge.findMany({
    where: { status: "OPEN", challengeDate: { lt: today } },
    select: { challengeDate: true },
    distinct: ["challengeDate"],
    orderBy: { challengeDate: "asc" },
  });

  let finalizedDates = 0;
  for (const row of due) {
    const dateKey = row.challengeDate.toISOString().slice(0, 10);
    await finalizeChallengesForDate(dateKey, { now });
    finalizedDates += 1;
  }
  return finalizedDates;
}

export async function finalizeClosedChallengeForRead(
  dateKey: string,
  gameId: GameId,
  now: Date = new Date(),
): Promise<void> {
  if (!isChallengeClosed(dateKey, now)) return;
  await finalizeChallenge(dateKey, gameId, { now });
}
