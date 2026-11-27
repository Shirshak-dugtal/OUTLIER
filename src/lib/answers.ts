import type { AnswerSeed } from "@/lib/types";

export const MAX_ANSWER_LENGTH = 80;

/**
 * Deterministic exact-match normalisation.
 *
 * - NFKD compatibility normalisation plus combining-mark removal folds accents.
 * - Lower-casing makes matching case-insensitive.
 * - Apostrophes are removed so "Newell's" and "Newells" match.
 * - "&" becomes "and" for club/team variants.
 * - Every remaining run of punctuation/whitespace becomes one space.
 *
 * No edit distance, token overlap or model-generated matching is used.
 */
export function normalizeAnswerText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019'`]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export interface MatchableAcceptedAnswer {
  id: string;
  canonicalLabel: string;
  normalizedKey: string;
  priorShare: number;
  aliases: { normalizedKey: string }[];
}

/** Exact alias lookup. Returns null for anything not explicitly registered. */
export function findAcceptedAnswer<T extends MatchableAcceptedAnswer>(
  rawAnswer: string,
  answers: T[],
): T | null {
  const normalized = normalizeAnswerText(rawAnswer);
  if (!normalized) return null;

  return (
    answers.find(
      (answer) =>
        answer.normalizedKey === normalized ||
        answer.aliases.some((alias) => alias.normalizedKey === normalized),
    ) ?? null
  );
}

export interface SpellingSuggestion {
  /** Canonical label the player most likely meant. */
  canonicalAnswer: string;
  /** Levenshtein distance between the normalised input and the matched key. */
  distance: number;
}

/** Short inputs are too ambiguous to suggest a correction for. */
const MIN_SUGGESTION_LENGTH = 5;

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Spelling hint only: never used for scoring. Returns the closest accepted
 * answer when the input is a near miss (a few edits) of a label or alias, so
 * the player can accept the corrected spelling before submitting.
 */
export function findSpellingSuggestion<T extends MatchableAcceptedAnswer>(
  rawAnswer: string,
  answers: T[],
): SpellingSuggestion | null {
  const normalized = normalizeAnswerText(rawAnswer);
  if (normalized.length < MIN_SUGGESTION_LENGTH) return null;
  // An exact match is not a spelling problem.
  if (findAcceptedAnswer(rawAnswer, answers)) return null;

  const maxDistance = normalized.length <= 8 ? 2 : 3;
  let best: SpellingSuggestion | null = null;

  for (const answer of answers) {
    const keys = [answer.normalizedKey, ...answer.aliases.map((alias) => alias.normalizedKey)];
    for (const key of keys) {
      if (Math.abs(key.length - normalized.length) > maxDistance) continue;
      const distance = levenshtein(normalized, key);
      if (distance === 0 || distance > maxDistance) continue;
      if (!best || distance < best.distance) {
        best = { canonicalAnswer: answer.canonicalLabel, distance };
      }
    }
  }

  return best;
}

export function normalizedPriorShares(answers: Pick<AnswerSeed, "priorShare">[]): number[] {
  const total = answers.reduce((sum, answer) => sum + Math.max(0, answer.priorShare), 0);
  if (total <= 0) {
    throw new Error("Accepted answers must have a positive prior distribution");
  }
  return answers.map((answer) => Math.max(0, answer.priorShare) / total);
}

export function priorPopularityPct(
  answers: Pick<AnswerSeed, "priorShare">[],
  index: number,
): number {
  return normalizedPriorShares(answers)[index] * 100;
}

export function buildAliasKeys(label: string, aliases: string[] = []): string[] {
  const keys = [label, ...aliases]
    .map((value) => normalizeAnswerText(value))
    .filter((value) => value.length > 0);
  return [...new Set(keys)];
}
