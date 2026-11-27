import type { Prisma } from "@prisma/client";
import { GAME_IDS, SCORING, type GameId } from "@/lib/games";
import { parseDateKey } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { isUniqueConstraintError } from "@/lib/db-errors";
import { normalizeAnswerText, normalizedPriorShares } from "@/lib/answers";
import { selectDailyQuestions } from "@/lib/questions/generate";
import type { QuestionSeed } from "@/lib/types";

export type ChallengeWithQuestions = Prisma.DailyChallengeGetPayload<{
  include: {
    questions: {
      include: {
        acceptedAnswers: { include: { aliases: true } };
        snapshot: true;
      };
    };
  };
}>;

const challengeInclude = {
  questions: {
    orderBy: { order: "asc" as const },
    include: {
      acceptedAnswers: { include: { aliases: true } },
      snapshot: true,
    },
  },
};

function acceptedAnswerCreateData(seed: QuestionSeed) {
  const shares = normalizedPriorShares(seed.answers);
  return seed.answers.map((answer, index) => {
    const normalizedKey = normalizeAnswerText(answer.label);
    const seen = new Set([normalizedKey]);
    const aliases: { alias: string; normalizedKey: string }[] = [];
    for (const alias of answer.aliases) {
      const key = normalizeAnswerText(alias);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      aliases.push({ alias, normalizedKey: key });
    }

    return {
      canonicalLabel: answer.label,
      normalizedKey,
      priorShare: shares[index],
      aliases: { create: aliases },
    };
  });
}

function questionCreateData(seed: QuestionSeed, order: number) {
  return {
    order,
    prompt: seed.prompt,
    category: seed.category,
    era: seed.era,
    explanation: seed.explanation,
    difficulty: seed.difficulty ?? "MEDIUM",
    acceptedAnswers: { create: acceptedAnswerCreateData(seed) },
  };
}

async function findChallenge(
  gameId: string,
  challengeDate: Date,
): Promise<ChallengeWithQuestions | null> {
  return prisma.dailyChallenge.findUnique({
    where: { gameId_challengeDate: { gameId, challengeDate } },
    include: challengeInclude,
  });
}

async function repairQuestions(
  challengeId: string,
  gameId: GameId,
  dateKey: string,
): Promise<void> {
  const seeds = selectDailyQuestions(gameId, dateKey);
  await prisma.$transaction(async (tx) => {
    for (const [order, seed] of seeds.entries()) {
      const existing = await tx.question.findUnique({
        where: { challengeId_order: { challengeId, order } },
        include: { acceptedAnswers: true },
      });
      if (!existing) {
        await tx.question.create({
          data: { challengeId, ...questionCreateData(seed, order) },
        });
      } else if (existing.acceptedAnswers.length === 0) {
        const answers = acceptedAnswerCreateData(seed);
        for (const answer of answers) {
          await tx.acceptedAnswer.create({
            data: { questionId: existing.id, ...answer },
          });
        }
      }
    }
  });
}

/**
 * Ensure all four challenges for a UTC date exist exactly once. The compound
 * unique key plus upsert-based repair make this safe under concurrent requests.
 */
export async function ensureDailyChallenges(
  dateKey: string,
): Promise<Record<GameId, ChallengeWithQuestions>> {
  const challengeDate = parseDateKey(dateKey);
  const result = {} as Record<GameId, ChallengeWithQuestions>;

  for (const gameId of GAME_IDS) {
    let challenge = await findChallenge(gameId, challengeDate);

    if (!challenge) {
      const seeds = selectDailyQuestions(gameId, dateKey);
      try {
        challenge = await prisma.dailyChallenge.create({
          data: {
            gameId,
            challengeDate,
            questionCount: seeds.length,
            status: "OPEN",
            seed: `${gameId}:${dateKey}`,
            questions: {
              create: seeds.map((seed, order) => questionCreateData(seed, order)),
            },
          },
          include: challengeInclude,
        });
      } catch (error) {
        // Another request created it first; fall through and read it back.
        if (!isUniqueConstraintError(error)) throw error;
        challenge = await findChallenge(gameId, challengeDate);
      }
    }

    if (!challenge) {
      throw new Error(`Unable to create daily challenge for ${gameId} on ${dateKey}`);
    }

    const needsRepair =
      challenge.questions.length !== SCORING.questionsPerChallenge ||
      challenge.questions.some((question) => question.acceptedAnswers.length === 0);
    if (needsRepair) {
      await repairQuestions(challenge.id, gameId, dateKey);
      challenge = await findChallenge(gameId, challengeDate);
    }

    if (
      !challenge ||
      challenge.questions.length !== SCORING.questionsPerChallenge ||
      challenge.questions.some((question) => question.acceptedAnswers.length === 0)
    ) {
      throw new Error(
        `Daily challenge for ${gameId} on ${dateKey} does not have ${SCORING.questionsPerChallenge} questions`,
      );
    }

    result[gameId] = challenge;
  }

  return result;
}

export async function getChallenge(
  dateKey: string,
  gameId: GameId,
): Promise<ChallengeWithQuestions> {
  const challenges = await ensureDailyChallenges(dateKey);
  return challenges[gameId];
}

export type { QuestionSeed };
