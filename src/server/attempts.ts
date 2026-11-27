import type { Prisma } from "@prisma/client";
import { GAMES, maxChallengeScoreFor, scoringFor, type GameId } from "@/lib/games";
import { prisma } from "@/lib/db";
import { isUniqueConstraintError } from "@/lib/db-errors";
import {
  findAcceptedAnswer,
  findSpellingSuggestion,
  normalizeAnswerText,
  priorPopularityPct,
} from "@/lib/answers";
import {
  currentDateKey,
  isChallengeClosed,
  isFutureDateKey,
} from "@/lib/dates";
import { remainingTimeMs, rarityScore, isTimedOut } from "@/lib/scoring";
import type {
  AnswerFeedback,
  PlayState,
  PublicQuestion,
  ReviewItem,
} from "@/lib/types";
import {
  getChallenge,
  type ChallengeWithQuestions,
} from "@/server/challenges";
import { finalizeClosedChallengeForRead } from "@/server/finalization";
import { getGameRank } from "@/server/leaderboards";
import { ServiceError } from "@/server/errors";

export { ServiceError };

const submissionInclude = {
  answers: { include: { acceptedAnswer: true } },
} as const;

type SubmissionWithAnswers = Prisma.ChallengeSubmissionGetPayload<{
  include: typeof submissionInclude;
}>;

async function loadSubmission(
  playerId: string,
  challengeId: string,
): Promise<SubmissionWithAnswers | null> {
  return prisma.challengeSubmission.findUnique({
    where: { playerId_challengeId: { playerId, challengeId } },
    include: submissionInclude,
  });
}

function publicQuestion(question: ChallengeWithQuestions["questions"][number]): PublicQuestion {
  return {
    index: question.order,
    prompt: question.prompt,
    category: question.category,
    era: question.era as PublicQuestion["era"],
  };
}

function toFeedback(
  question: ChallengeWithQuestions["questions"][number],
  answer: SubmissionWithAnswers["answers"][number],
  finalized: boolean,
): AnswerFeedback {
  const useFinal = finalized && answer.finalPoints !== null;
  const points = useFinal ? (answer.finalPoints ?? 0) : answer.provisionalPoints;
  const popularityPct = useFinal
    ? answer.finalPopularityPct
    : answer.provisionalPopularityPct;

  return {
    questionIndex: question.order,
    rawAnswer: answer.rawAnswer,
    isCorrect: answer.isCorrect,
    points,
    timedOut: answer.timedOut,
    elapsedMs: answer.elapsedMs,
    canonicalAnswer: answer.acceptedAnswer?.canonicalLabel ?? null,
    popularityPct: answer.isCorrect ? popularityPct : null,
    scoreStatus: useFinal ? "FINAL" : "PROVISIONAL",
    explanation: question.explanation,
  };
}

function baseState(
  gameId: GameId,
  dateKey: string,
  now: Date,
  closed: boolean,
  finalized: boolean,
): Omit<PlayState, "status"> {
  const config = scoringFor(gameId);
  return {
    game: GAMES[gameId],
    dateKey,
    totalQuestions: config.questionsPerChallenge,
    scoring: {
      timeLimitMs: config.timeLimitMs,
      maxPointsPerQuestion: config.maxPointsPerQuestion,
      maxChallengeScore: maxChallengeScoreFor(config),
      rarityGamma: config.rarityGamma,
    },
    score: 0,
    provisionalScore: 0,
    finalScore: null,
    scoreStatus: finalized ? "FINAL" : "PROVISIONAL",
    isFinalized: finalized,
    isClosed: closed,
    correctCount: 0,
    answeredCount: 0,
    currentQuestionIndex: 0,
    questionStartedAt: null,
    serverNow: now.toISOString(),
    remainingMs: null,
    question: null,
    feedback: null,
    completedAt: null,
    rank: null,
    review: null,
  };
}

async function buildPlayStateForChallenge(
  playerId: string,
  challenge: ChallengeWithQuestions,
  dateKey: string,
  now: Date,
): Promise<PlayState> {
  const gameId = challenge.gameId as GameId;
  const submission = await loadSubmission(playerId, challenge.id);
  const finalized = challenge.status === "FINALIZED";
  const closed = isChallengeClosed(dateKey, now);
  const base = baseState(gameId, dateKey, now, closed, finalized);

  if (!submission) {
    return { ...base, status: "NOT_STARTED" };
  }

  const score = finalized
    ? (submission.finalScore ?? submission.provisionalScore)
    : submission.provisionalScore;

  if (submission.status === "COMPLETED") {
    const rank = await getGameRank(dateKey, gameId, playerId);
    const review: ReviewItem[] = challenge.questions.flatMap((question) => {
      const answer = submission.answers.find((entry) => entry.questionId === question.id);
      if (!answer) return [];
      return [
        {
          ...toFeedback(question, answer, finalized),
          prompt: question.prompt,
          category: question.category,
          provisionalPoints: answer.provisionalPoints,
          finalPoints: answer.finalPoints,
        },
      ];
    });

    return {
      ...base,
      status: "COMPLETED",
      score,
      provisionalScore: submission.provisionalScore,
      finalScore: submission.finalScore,
      scoreStatus: finalized ? "FINAL" : "PROVISIONAL",
      correctCount: submission.correctCount,
      answeredCount: submission.answers.length,
      currentQuestionIndex: submission.currentQuestionIndex,
      completedAt: submission.completedAt?.toISOString() ?? null,
      rank,
      review,
    };
  }

  const current = challenge.questions.find(
    (question) => question.order === submission.currentQuestionIndex,
  );
  if (!current) {
    throw new ServiceError(
      "INVALID_STATE",
      409,
      "This challenge is in an unexpected state. Please start a new attempt.",
    );
  }

  const currentAnswer = submission.answers.find((entry) => entry.questionId === current.id);
  const feedback = currentAnswer ? toFeedback(current, currentAnswer, finalized) : null;
  const remaining =
    !closed && !currentAnswer && submission.questionStartedAt
      ? remainingTimeMs(submission.questionStartedAt, now, scoringFor(gameId))
      : closed
        ? 0
        : null;

  return {
    ...base,
    status: "IN_PROGRESS",
    score,
    provisionalScore: submission.provisionalScore,
    finalScore: submission.finalScore,
    scoreStatus: finalized ? "FINAL" : "PROVISIONAL",
    correctCount: submission.correctCount,
    answeredCount: submission.answers.length,
    currentQuestionIndex: submission.currentQuestionIndex,
    questionStartedAt: submission.questionStartedAt?.toISOString() ?? null,
    remainingMs: remaining,
    question: publicQuestion(current),
    feedback,
  };
}

export async function getPlayState(
  playerId: string,
  dateKey: string,
  gameId: GameId,
  now: Date = new Date(),
): Promise<PlayState> {
  if (isFutureDateKey(dateKey, now)) {
    throw new ServiceError("FUTURE_DATE", 400, "That arena day has not started yet.");
  }

  if (isChallengeClosed(dateKey, now)) {
    await finalizeClosedChallengeForRead(dateKey, gameId, now);
  }

  const challenge = await getChallenge(dateKey, gameId);
  return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
}

/**
 * Create a submission once per player/challenge. Calling it again resumes the
 * existing submission (or returns the completed result) without resetting it.
 */
export async function startAttempt(
  playerId: string,
  dateKey: string,
  gameId: GameId,
  now: Date = new Date(),
): Promise<PlayState> {
  if (isFutureDateKey(dateKey, now)) {
    throw new ServiceError("FUTURE_DATE", 400, "That arena day has not started yet.");
  }

  const challenge = await getChallenge(dateKey, gameId);
  const existing = await loadSubmission(playerId, challenge.id);

  if (challenge.status === "FINALIZED" || isChallengeClosed(dateKey, now)) {
    if (!existing) {
      await finalizeClosedChallengeForRead(dateKey, gameId, now);
      throw new ServiceError(
        "CHALLENGE_CLOSED",
        409,
        "This challenge has closed. Its final scores are already locked.",
      );
    }
    if (isChallengeClosed(dateKey, now)) {
      await finalizeClosedChallengeForRead(dateKey, gameId, now);
    }
    return getPlayState(playerId, dateKey, gameId, now);
  }

  if (!existing) {
    try {
      await prisma.challengeSubmission.create({
        data: {
          playerId,
          challengeId: challenge.id,
          currentQuestionIndex: 0,
          questionStartedAt: now,
        },
      });
    } catch (error) {
      // Two concurrent start requests: the unique key guarantees one submission.
      if (!isUniqueConstraintError(error)) throw error;
    }
  }

  const submission = await loadSubmission(playerId, challenge.id);
  if (submission && submission.status === "IN_PROGRESS" && !submission.questionStartedAt) {
    await prisma.challengeSubmission.update({
      where: { id: submission.id },
      data: { questionStartedAt: now },
    });
  }

  return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
}

export interface AnswerSpellingSuggestion {
  canonicalAnswer: string;
}

/**
 * Suggest the canonical spelling for a near miss without recording anything.
 * Returns null unless the player is on this exact live question with time left,
 * so the answer registry cannot be probed from outside an active attempt.
 */
export async function suggestAnswerSpelling(
  playerId: string,
  dateKey: string,
  gameId: GameId,
  questionIndex: number,
  rawAnswer: string,
  now: Date = new Date(),
): Promise<AnswerSpellingSuggestion | null> {
  const cleanAnswer = rawAnswer.trim();
  if (!cleanAnswer) return null;
  if (isChallengeClosed(dateKey, now) || isFutureDateKey(dateKey, now)) return null;

  const challenge = await getChallenge(dateKey, gameId);
  if (challenge.status === "FINALIZED") return null;

  const submission = await loadSubmission(playerId, challenge.id);
  if (!submission || submission.status !== "IN_PROGRESS") return null;
  if (!submission.questionStartedAt) return null;
  if (submission.currentQuestionIndex !== questionIndex) return null;

  const question = challenge.questions.find((entry) => entry.order === questionIndex);
  if (!question) return null;
  if (submission.answers.some((entry) => entry.questionId === question.id)) return null;

  const elapsedMs = Math.max(0, now.getTime() - submission.questionStartedAt.getTime());
  if (isTimedOut(elapsedMs, scoringFor(gameId))) return null;

  const suggestion = findSpellingSuggestion(cleanAnswer, question.acceptedAnswers);
  return suggestion ? { canonicalAnswer: suggestion.canonicalAnswer } : null;
}

export async function submitAnswer(
  playerId: string,
  dateKey: string,
  gameId: GameId,
  questionIndex: number,
  rawAnswer: string,
  now: Date = new Date(),
): Promise<PlayState> {
  if (isChallengeClosed(dateKey, now)) {
    throw new ServiceError(
      "CHALLENGE_CLOSED",
      409,
      "The submission window has closed. Final scores are now being calculated.",
    );
  }
  if (isFutureDateKey(dateKey, now)) {
    throw new ServiceError("FUTURE_DATE", 400, "That arena day has not started yet.");
  }

  const challenge = await getChallenge(dateKey, gameId);
  if (challenge.status === "FINALIZED") {
    throw new ServiceError("ALREADY_FINALIZED", 409, "This challenge is already finalised.");
  }

  const submission = await loadSubmission(playerId, challenge.id);

  if (!submission) {
    throw new ServiceError("NOT_STARTED", 409, "Start this challenge before answering.");
  }
  if (submission.status === "COMPLETED") {
    throw new ServiceError("ALREADY_COMPLETED", 409, "This challenge is already complete.");
  }
  if (questionIndex !== submission.currentQuestionIndex) {
    const answered = submission.answers.some(
      (answer) =>
        challenge.questions.find((question) => question.id === answer.questionId)?.order ===
        questionIndex,
    );
    if (answered) {
      return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
    }
    throw new ServiceError(
      "OUT_OF_ORDER",
      409,
      "That is not the current question. Reload to continue.",
    );
  }

  const question = challenge.questions.find((entry) => entry.order === questionIndex);
  if (!question) {
    throw new ServiceError("NOT_FOUND", 404, "Question not found.");
  }

  const priorAnswer = submission.answers.find((entry) => entry.questionId === question.id);
  if (priorAnswer) {
    return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
  }

  if (!submission.questionStartedAt) {
    throw new ServiceError("INVALID_STATE", 409, "The question timer has not started.");
  }

  const config = scoringFor(gameId);
  const cleanAnswer = rawAnswer.trim();
  const elapsedMs = Math.max(0, now.getTime() - submission.questionStartedAt.getTime());
  const timedOut = cleanAnswer.length === 0 || isTimedOut(elapsedMs, config);
  const accepted =
    !timedOut && cleanAnswer.length > 0
      ? findAcceptedAnswer(cleanAnswer, question.acceptedAnswers)
      : null;
  const acceptedIndex = accepted
    ? question.acceptedAnswers.findIndex((answer) => answer.id === accepted.id)
    : -1;
  const provisionalPopularityPct =
    accepted && acceptedIndex >= 0
      ? priorPopularityPct(question.acceptedAnswers, acceptedIndex)
      : 0;
  const isCorrect = Boolean(accepted) && !timedOut;
  const provisionalPoints = isCorrect
    ? rarityScore(provisionalPopularityPct, config)
    : 0;

  try {
    await prisma.$transaction([
      prisma.submissionAnswer.create({
        data: {
          submissionId: submission.id,
          questionId: question.id,
          rawAnswer: cleanAnswer,
          normalizedAnswer: normalizeAnswerText(cleanAnswer) || null,
          acceptedAnswerId: isCorrect ? accepted!.id : null,
          isCorrect,
          timedOut,
          elapsedMs: Math.min(elapsedMs, 2_147_483_647),
          provisionalPoints,
          provisionalPopularityPct,
          answeredAt: now,
        },
      }),
      prisma.challengeSubmission.update({
        where: { id: submission.id },
        data: {
          provisionalScore: { increment: provisionalPoints },
          correctCount: { increment: isCorrect ? 1 : 0 },
        },
      }),
    ]);
  } catch (error) {
    // Concurrent duplicate submission: the unique key wins and the state below
    // will include the stored answer.
    if (!isUniqueConstraintError(error)) throw error;
  }

  return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
}

/**
 * Move to the next question only after the current one has been answered. This
 * keeps feedback reading time out of the next question's 30-second window.
 */
export async function advanceAttempt(
  playerId: string,
  dateKey: string,
  gameId: GameId,
  now: Date = new Date(),
): Promise<PlayState> {
  const challenge = await getChallenge(dateKey, gameId);
  const submission = await loadSubmission(playerId, challenge.id);

  if (!submission) {
    throw new ServiceError("NOT_STARTED", 409, "Start this challenge first.");
  }
  if (submission.status === "COMPLETED") {
    return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
  }
  if (isChallengeClosed(dateKey, now) || challenge.status === "FINALIZED") {
    throw new ServiceError(
      "CHALLENGE_CLOSED",
      409,
      "The submission window has closed; this run can no longer be advanced.",
    );
  }

  const current = challenge.questions.find(
    (question) => question.order === submission.currentQuestionIndex,
  );
  if (!current) {
    throw new ServiceError("INVALID_STATE", 409, "Unexpected challenge state.");
  }

  const answered = submission.answers.find((entry) => entry.questionId === current.id);
  if (!answered) {
    // Idempotent no-op: never advance past an unanswered question.
    return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
  }

  const isLastQuestion =
    submission.currentQuestionIndex >= challenge.questions.length - 1;

  await prisma.challengeSubmission.update({
    where: { id: submission.id },
    data: isLastQuestion
      ? {
          status: "COMPLETED",
          completedAt: now,
          questionStartedAt: null,
        }
      : {
          currentQuestionIndex: submission.currentQuestionIndex + 1,
          questionStartedAt: now,
        },
  });

  return buildPlayStateForChallenge(playerId, challenge, dateKey, now);
}

export function currentArenaDateKey(now: Date = new Date()): string {
  return currentDateKey(now);
}
