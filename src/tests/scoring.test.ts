import { describe, expect, it } from "vitest";
import { SCORING } from "@/lib/games";
import { isTimedOut, rarityScore, remainingTimeMs } from "@/lib/scoring";

describe("crowd rarity scoring", () => {
  it("rewards unpopular answers and pays almost nothing for universal answers", () => {
    expect(rarityScore(0)).toBe(1_000);
    expect(rarityScore(1)).toBe(995);
    expect(rarityScore(10)).toBe(949);
    expect(rarityScore(20)).toBe(894);
    expect(rarityScore(60)).toBe(632);
    expect(rarityScore(100)).toBe(0);
  });

  it("is monotonically decreasing as popularity rises", () => {
    const scores = [0, 1, 5, 10, 25, 50, 75, 99, 100].map((pct) => rarityScore(pct));
    for (let index = 1; index < scores.length; index += 1) {
      expect(scores[index]).toBeLessThanOrEqual(scores[index - 1]);
    }
  });

  it("clamps percentages and never exceeds Pmax", () => {
    expect(rarityScore(-20)).toBe(1_000);
    expect(rarityScore(140)).toBe(0);
    expect(rarityScore(Number.NaN)).toBe(0);
    for (const pct of [-1, 0, 10, 50, 100, 101]) {
      expect(rarityScore(pct)).toBeGreaterThanOrEqual(0);
      expect(rarityScore(pct)).toBeLessThanOrEqual(SCORING.maxPointsPerQuestion);
    }
  });

  it("supports a configurable exponent and maximum", () => {
    const linear = { ...SCORING, rarityGamma: 1, maxPointsPerQuestion: 500 };
    expect(rarityScore(60, linear)).toBe(200);
    expect(rarityScore(0, linear)).toBe(500);
    expect(rarityScore(100, linear)).toBe(0);
  });
});

describe("server-enforced timer", () => {
  it("accepts answers within 30 seconds", () => {
    expect(isTimedOut(0)).toBe(false);
    expect(isTimedOut(SCORING.timeLimitMs)).toBe(false);
  });

  it("allows only the small transport grace", () => {
    expect(isTimedOut(SCORING.timeLimitMs + SCORING.serverGraceMs)).toBe(false);
    expect(isTimedOut(SCORING.timeLimitMs + SCORING.serverGraceMs + 1)).toBe(true);
    expect(isTimedOut(45_000)).toBe(true);
  });

  it("computes the remaining time from a server timestamp", () => {
    const startedAt = new Date("2026-11-25T12:00:00.000Z");
    expect(remainingTimeMs(startedAt, new Date("2026-11-25T12:00:10.000Z"))).toBe(20_000);
    expect(remainingTimeMs(startedAt, new Date("2026-11-25T12:00:45.000Z"))).toBe(0);
  });
});
