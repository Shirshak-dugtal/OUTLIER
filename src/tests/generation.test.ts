import { describe, expect, it } from "vitest";
import {
  GAMES,
  GAME_IDS,
  SCORING,
  SCORING_BY_GAME,
  scoringFor,
  type GameId,
} from "@/lib/games";
import { QUESTION_BANK } from "@/lib/questions/bank";
import { selectDailyQuestions } from "@/lib/questions/generate";
import { buildAliasKeys, normalizeAnswerText } from "@/lib/answers";
import { isGameId } from "@/lib/games";

const DATE_KEYS = [
  "2026-11-25",
  "2026-11-26",
  "2026-11-27",
  "2026-12-01",
  "2027-01-01",
];

describe("game catalogue", () => {
  it("supports exactly the four required game identifiers", () => {
    expect([...GAME_IDS]).toEqual(["VALORANT", "CS2", "LOL", "FOOTBALL"]);
    expect(GAME_IDS.map((id) => GAMES[id].name)).toEqual([
      "Valorant",
      "Counter-Strike 2",
      "League of Legends",
      "Football",
    ]);
  });

  it("provides an identical, independent rarity configuration per game", () => {
    for (const gameId of GAME_IDS) {
      expect(SCORING_BY_GAME[gameId]).toBeDefined();
      expect(scoringFor(gameId)).toEqual(SCORING);
      expect(scoringFor(gameId).questionsPerChallenge).toBe(7);
      expect(scoringFor(gameId).timeLimitMs).toBe(30_000);
      expect(scoringFor(gameId).maxPointsPerQuestion).toBe(1_000);
      expect(scoringFor(gameId).rarityGamma).toBe(0.5);
      expect(scoringFor(gameId).scoringVersion).toBe("rarity-v1");
    }
  });

  it("rejects unknown game identifiers", () => {
    expect(isGameId("VALORANT")).toBe(true);
    expect(isGameId("FOOTBALL")).toBe(true);
    expect(isGameId("OVERWATCH")).toBe(false);
    expect(isGameId("")).toBe(false);
  });
});

describe("free-text question bank integrity", () => {
  for (const gameId of GAME_IDS) {
    it(`${gameId} has enough multi-answer free-text questions`, () => {
      const bank = QUESTION_BANK[gameId];
      expect(bank.length).toBeGreaterThanOrEqual(SCORING.questionsPerChallenge + 3);

      const prompts = new Set<string>();
      for (const question of bank) {
        expect(question.prompt.length).toBeGreaterThan(10);
        expect(question.prompt.toLowerCase()).not.toContain("which of the following");
        expect(question.answers.length).toBeGreaterThanOrEqual(4);
        expect(question.category.length).toBeGreaterThan(0);
        expect(["HISTORICAL", "MODERN", "CURRENT"]).toContain(question.era);
        expect(question.explanation.length).toBeGreaterThan(10);
        expect(prompts.has(question.prompt)).toBe(false);
        prompts.add(question.prompt);

        const priorTotal = question.answers.reduce(
          (sum, answer) => sum + answer.priorShare,
          0,
        );
        expect(priorTotal).toBeCloseTo(1, 4);

        const canonicalKeys = new Set<string>();
        const aliasOwner = new Map<string, string>();
        for (const answer of question.answers) {
          expect(answer.label.trim().length).toBeGreaterThan(0);
          expect(answer.priorShare).toBeGreaterThan(0);
          const key = normalizeAnswerText(answer.label);
          expect(key.length).toBeGreaterThan(0);
          expect(canonicalKeys.has(key)).toBe(false);
          canonicalKeys.add(key);

          const keys = buildAliasKeys(answer.label, answer.aliases);
          expect(keys).toContain(key);
          for (const aliasKey of keys) {
            const owner = aliasOwner.get(aliasKey);
            if (owner !== undefined) {
              expect(owner).toBe(answer.label);
            }
            aliasOwner.set(aliasKey, answer.label);
          }
        }

        expect(aliasOwner.size).toBeGreaterThanOrEqual(question.answers.length);
      }

      expect(bank.some((question) => question.era === "CURRENT")).toBe(true);
      expect(new Set(bank.map((question) => question.category)).size).toBeGreaterThanOrEqual(3);
    });
  }

  it("never exposes multiple-choice fields", () => {
    for (const gameId of GAME_IDS) {
      for (const question of QUESTION_BANK[gameId]) {
        expect("options" in question).toBe(false);
        expect("correctIndex" in question).toBe(false);
      }
    }
  });
});

describe("daily free-text selection", () => {
  for (const gameId of GAME_IDS) {
    it(`${gameId} builds seven unique questions with accepted answers`, () => {
      for (const dateKey of DATE_KEYS) {
        const selected = selectDailyQuestions(gameId, dateKey);
        expect(selected).toHaveLength(SCORING.questionsPerChallenge);
        expect(new Set(selected.map((question) => question.prompt)).size).toBe(
          SCORING.questionsPerChallenge,
        );

        const source = QUESTION_BANK[gameId as GameId];
        for (const question of selected) {
          expect(question.answers.length).toBeGreaterThanOrEqual(4);
          expect(source.some((entry) => entry.prompt === question.prompt)).toBe(true);
          expect("options" in question).toBe(false);
        }
      }
    });

    it(`${gameId} includes current-season coverage and category variety`, () => {
      const selected = selectDailyQuestions(gameId, "2026-11-25");
      expect(selected.some((question) => question.era === "CURRENT")).toBe(true);
      expect(new Set(selected.map((question) => question.category)).size).toBeGreaterThanOrEqual(3);
    });

    it(`${gameId} is deterministic for a date and user-independent`, () => {
      const first = selectDailyQuestions(gameId, "2026-11-25");
      const second = selectDailyQuestions(gameId, "2026-11-25");
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    });

    it(`${gameId} produces different sets on different days`, () => {
      const sets = DATE_KEYS.map(
        (dateKey) =>
          new Set(selectDailyQuestions(gameId, dateKey).map((question) => question.prompt)),
      );
      expect(new Set(sets.map((set) => [...set].sort().join("|"))).size).toBeGreaterThan(1);
    });
  }

  it("generates 28 free-text questions across the four daily challenges", () => {
    const total = GAME_IDS.reduce(
      (sum, gameId) =>
        sum + selectDailyQuestions(gameId, "2026-11-25").length,
      0,
    );
    expect(total).toBe(28);
  });
});
