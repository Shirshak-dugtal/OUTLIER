import { SCORING, type ScoringConfig } from "@/lib/games";

/**
 * Crowd rarity score.
 *
 * p is the answer's share of valid submissions (0..1). A common answer earns
 * close to zero; a rare answer approaches Pmax. The exponent is configurable
 * per game and the result is clamped to [0, Pmax].
 */
export function rarityScore(
  popularityPct: number,
  config: ScoringConfig = SCORING,
): number {
  const popularity =
    Number.isFinite(popularityPct) ? Math.min(100, Math.max(0, popularityPct)) / 100 : 1;
  const raw = config.maxPointsPerQuestion * Math.pow(1 - popularity, config.rarityGamma);
  return Math.min(
    config.maxPointsPerQuestion,
    Math.max(0, Math.round(raw)),
  );
}

/**
 * The server, not the browser, decides whether an answer arrived in time.
 * A small transport grace is the only tolerance.
 */
export function isTimedOut(elapsedMs: number, config: ScoringConfig = SCORING): boolean {
  return elapsedMs > config.timeLimitMs + config.serverGraceMs;
}

export function remainingTimeMs(
  questionStartedAt: Date,
  now: Date,
  config: ScoringConfig = SCORING,
): number {
  const elapsed = now.getTime() - questionStartedAt.getTime();
  return Math.max(0, config.timeLimitMs - Math.max(0, elapsed));
}
