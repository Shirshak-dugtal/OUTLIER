export const GAME_IDS = ["VALORANT", "CS2", "LOL", "FOOTBALL"] as const;

export type GameId = (typeof GAME_IDS)[number];

export type GameCategory = "Esports" | "Football";

export interface GameMeta {
  id: GameId;
  name: string;
  shortName: string;
  category: GameCategory;
  tagline: string;
  /** Primary brand accent used by the UI. */
  accent: string;
  accentSoft: string;
  /** Short lettermark rendered inside the game badge. */
  mark: string;
}

export const GAMES: Record<GameId, GameMeta> = {
  VALORANT: {
    id: "VALORANT",
    name: "Valorant",
    shortName: "VAL",
    category: "Esports",
    tagline: "Agents, maps and international stages",
    accent: "#ff4655",
    accentSoft: "rgba(255, 70, 85, 0.14)",
    mark: "V",
  },
  CS2: {
    id: "CS2",
    name: "Counter-Strike 2",
    shortName: "CS2",
    category: "Esports",
    tagline: "Majors, utility and iconic maps",
    accent: "#f5a623",
    accentSoft: "rgba(245, 166, 35, 0.14)",
    mark: "CS2",
  },
  LOL: {
    id: "LOL",
    name: "League of Legends",
    shortName: "LoL",
    category: "Esports",
    tagline: "Champions, regions and Worlds history",
    accent: "#3ec6e0",
    accentSoft: "rgba(62, 198, 224, 0.14)",
    mark: "LoL",
  },
  FOOTBALL: {
    id: "FOOTBALL",
    name: "Football",
    shortName: "FB",
    category: "Football",
    tagline: "Europe's leagues, records and legends",
    accent: "#4ade80",
    accentSoft: "rgba(74, 222, 128, 0.14)",
    mark: "FB",
  },
};

export const GAME_LIST: GameMeta[] = GAME_IDS.map((id) => GAMES[id]);

export function isGameId(value: string): value is GameId {
  return (GAME_IDS as readonly string[]).includes(value);
}

export interface ScoringConfig {
  questionsPerChallenge: number;
  timeLimitMs: number;
  /**
   * Small transport tolerance for the client's timeout submission. The server
   * still rejects answers made after the deadline; this only prevents a
   * 30s + network-latency answer from being unfairly discarded.
   */
  serverGraceMs: number;
  /** Maximum rarity points for one question. */
  maxPointsPerQuestion: number;
  /** Exponent in rarityScore = Pmax × (1 - p)^gamma. */
  rarityGamma: number;
  /**
   * Minimum number of valid live submissions before final crowd percentages
   * are used. Below this threshold the fixed historical priors are used.
   */
  minFinalSample: number;
  scoringVersion: string;
}

/**
 * Every challenge has its own scoring configuration. The values are currently
 * identical across games so per-game results remain directly comparable on the
 * combined board; changing one game's values would deliberately weight it.
 */
export const SCORING: ScoringConfig = {
  questionsPerChallenge: 7,
  timeLimitMs: 30_000,
  serverGraceMs: 1_500,
  maxPointsPerQuestion: 1_000,
  rarityGamma: 0.5,
  minFinalSample: 10,
  scoringVersion: "rarity-v1",
};

export const SCORING_BY_GAME: Record<GameId, ScoringConfig> = {
  VALORANT: { ...SCORING },
  CS2: { ...SCORING },
  LOL: { ...SCORING },
  FOOTBALL: { ...SCORING },
};

export function scoringFor(gameId: GameId): ScoringConfig {
  return SCORING_BY_GAME[gameId];
}

export function maxChallengeScoreFor(config: ScoringConfig = SCORING): number {
  return config.questionsPerChallenge * config.maxPointsPerQuestion;
}

export const MAX_CHALLENGE_SCORE = maxChallengeScoreFor(SCORING);

export const MAX_COMBINED_SCORE = MAX_CHALLENGE_SCORE * GAME_IDS.length;

export const TOTAL_DAILY_QUESTIONS = SCORING.questionsPerChallenge * GAME_IDS.length;
