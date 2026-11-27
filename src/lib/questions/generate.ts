import { SCORING, type GameId } from "@/lib/games";
import type { QuestionSeed } from "@/lib/types";
import { QUESTION_BANK } from "@/lib/questions/bank";

/** FNV-1a: stable across Node versions and platforms. */
export function hashStringToSeed(value: string): number {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

/** Small, fast, deterministic PRNG. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    [items[index], items[swapIndex]] = [items[swapIndex], items[index]];
  }
  return items;
}

/**
 * Build the exact seven free-text questions for a game on a date. The output
 * depends only on (gameId, dateKey), never on the user, request order or server
 * clock, so every player receives an identical challenge.
 */
export function selectDailyQuestions(gameId: GameId, dateKey: string): QuestionSeed[] {
  const pool = QUESTION_BANK[gameId];
  const questionCount = SCORING.questionsPerChallenge;
  if (!pool || pool.length < questionCount) {
    throw new Error(`Question bank for ${gameId} is too small`);
  }

  const seed = hashStringToSeed(`${gameId}:${dateKey}`);
  const rng = mulberry32(seed);
  const shuffledPool = shuffleInPlace([...pool], rng);
  const picked: QuestionSeed[] = [];
  const pickedPrompts = new Set<string>();
  const categoryCounts = new Map<string, number>();

  const add = (question: QuestionSeed) => {
    picked.push(question);
    pickedPrompts.add(question.prompt);
    categoryCounts.set(question.category, (categoryCounts.get(question.category) ?? 0) + 1);
  };

  // Guarantee current-season representation every day.
  const current = shuffledPool.find((question) => question.era === "CURRENT");
  if (current) add(current);

  // Prefer variety: no category contributes more than two questions.
  for (const question of shuffledPool) {
    if (picked.length >= questionCount) break;
    if (pickedPrompts.has(question.prompt)) continue;
    if ((categoryCounts.get(question.category) ?? 0) >= 2) continue;
    add(question);
  }

  // Fill any remaining slots if the category cap made the set short.
  for (const question of shuffledPool) {
    if (picked.length >= questionCount) break;
    if (pickedPrompts.has(question.prompt)) continue;
    add(question);
  }

  if (picked.length !== questionCount) {
    throw new Error(`Could not build ${questionCount} unique questions for ${gameId}`);
  }

  shuffleInPlace(picked, rng);
  return picked;
}
