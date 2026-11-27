import { describe, expect, it } from "vitest";
import {
  buildAliasKeys,
  findAcceptedAnswer,
  findSpellingSuggestion,
  normalizeAnswerText,
  normalizedPriorShares,
} from "@/lib/answers";
import type { MatchableAcceptedAnswer } from "@/lib/answers";

function accepted(
  id: string,
  label: string,
  priorShare: number,
  aliases: string[] = [],
): MatchableAcceptedAnswer {
  return {
    id,
    canonicalLabel: label,
    normalizedKey: normalizeAnswerText(label),
    priorShare,
    aliases: aliases.map((alias) => ({ normalizedKey: normalizeAnswerText(alias) })),
  };
}

const answers = [
  accepted("cr7", "Cristiano Ronaldo", 0.4, ["CR7", "Cristiano"]),
  accepted("benzema", "Karim Benzema", 0.3, ["Benzema"]),
  accepted("real", "Real Madrid CF", 0.15, ["Real Madrid"]),
  accepted("utd", "Manchester United", 0.1, ["Man United", "Man Utd"]),
  accepted("di-maria", "Ángel Di María", 0.05, ["Di Maria"]),
];

describe("answer normalisation", () => {
  it("is case-insensitive and collapses whitespace", () => {
    expect(normalizeAnswerText("  cRiStIaNo   RONALDO ")).toBe("cristiano ronaldo");
  });

  it("folds accents and Unicode compatibility forms", () => {
    expect(normalizeAnswerText("Ángel Di María")).toBe("angel di maria");
    expect(normalizeAnswerText("Mesut Özil")).toBe("mesut ozil");
    expect(normalizeAnswerText("ＫＡＲＩＭ")).toBe("karim");
  });

  it("removes apostrophes and normalises ampersands and punctuation", () => {
    expect(normalizeAnswerText("Newell's Old Boys")).toBe("newells old boys");
    expect(normalizeAnswerText("Nunu & Willump")).toBe("nunu and willump");
    expect(normalizeAnswerText("KAY/O")).toBe("kay o");
  });
});

describe("exact accepted-answer matching", () => {
  it("accepts canonical labels, aliases and approved variants", () => {
    expect(findAcceptedAnswer("cristiano ronaldo", answers)?.id).toBe("cr7");
    expect(findAcceptedAnswer("CR7", answers)?.id).toBe("cr7");
    expect(findAcceptedAnswer("  cristiano  ", answers)?.id).toBe("cr7");
    expect(findAcceptedAnswer("Real Madrid", answers)?.id).toBe("real");
    expect(findAcceptedAnswer("Man Utd", answers)?.id).toBe("utd");
    expect(findAcceptedAnswer("Angel Di Maria", answers)?.id).toBe("di-maria");
    expect(findAcceptedAnswer("Ángel Di María", answers)?.id).toBe("di-maria");
  });

  it("does not use fuzzy matching for misspellings or extensions", () => {
    expect(findAcceptedAnswer("Ronald", answers)).toBeNull();
    expect(findAcceptedAnswer("Cristiano Ronaldo Jr", answers)).toBeNull();
    expect(findAcceptedAnswer("Manchester Unite", answers)).toBeNull();
    expect(findAcceptedAnswer("Real Madrid Castilla", answers)).toBeNull();
    expect(findAcceptedAnswer("not a footballer", answers)).toBeNull();
  });

  it("rejects empty input", () => {
    expect(findAcceptedAnswer("", answers)).toBeNull();
    expect(findAcceptedAnswer("   \n ", answers)).toBeNull();
  });
});

describe("spelling suggestions", () => {
  it("suggests the canonical answer for a near miss", () => {
    expect(findSpellingSuggestion("Cristiano Ronald", answers)?.canonicalAnswer).toBe(
      "Cristiano Ronaldo",
    );
    expect(findSpellingSuggestion("Karem Benzema", answers)?.canonicalAnswer).toBe(
      "Karim Benzema",
    );
    expect(findSpellingSuggestion("Manchester Unite", answers)?.canonicalAnswer).toBe(
      "Manchester United",
    );
    expect(findSpellingSuggestion("Man Untd", answers)?.canonicalAnswer).toBe(
      "Manchester United",
    );
  });

  it("folds accents before comparing", () => {
    expect(findSpellingSuggestion("Angel Di Mareea", answers)?.canonicalAnswer).toBe(
      "Ángel Di María",
    );
  });

  it("stays silent for exact matches, short input and unrelated answers", () => {
    expect(findSpellingSuggestion("Cristiano Ronaldo", answers)).toBeNull();
    expect(findSpellingSuggestion("CR7", answers)).toBeNull();
    expect(findSpellingSuggestion("ron", answers)).toBeNull();
    expect(findSpellingSuggestion("not a footballer", answers)).toBeNull();
    expect(findSpellingSuggestion("Lionel Messi", answers)).toBeNull();
  });
});

describe("prior distribution helpers", () => {
  it("normalises fixed historical shares to one", () => {
    const shares = normalizedPriorShares([{ priorShare: 2 }, { priorShare: 3 }, { priorShare: 5 }]);
    expect(shares).toEqual([0.2, 0.3, 0.5]);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
  });

  it("rejects an empty or zero prior distribution", () => {
    expect(() => normalizedPriorShares([])).toThrow();
    expect(() => normalizedPriorShares([{ priorShare: 0 }])).toThrow();
  });

  it("builds a de-duplicated set of canonical and alias keys", () => {
    expect(buildAliasKeys("KAY/O", ["KAYO", "Kay-O", "kay/o"])).toEqual([
      "kay o",
      "kayo",
    ]);
  });
});
