import type { GameId, GameMeta } from "@/lib/games";

export type Era = "HISTORICAL" | "MODERN" | "CURRENT";
export type ScoreStatus = "PROVISIONAL" | "FINAL";

export interface AnswerSeed {
  label: string;
  aliases: string[];
  /** Fixed historical popularity share (0..1) used for provisional scoring. */
  priorShare: number;
}

export interface QuestionSeed {
  prompt: string;
  category: string;
  era: Era;
  explanation: string;
  difficulty?: "EASY" | "MEDIUM" | "HARD";
  answers: AnswerSeed[];
}

export interface PublicQuestion {
  index: number;
  prompt: string;
  category: string;
  era: Era;
}

export interface AnswerFeedback {
  questionIndex: number;
  rawAnswer: string;
  isCorrect: boolean;
  timedOut: boolean;
  /** Points under the currently displayed score model. */
  points: number;
  elapsedMs: number;
  canonicalAnswer: string | null;
  /** Percentage of valid submissions (or the fixed prior) choosing this answer. */
  popularityPct: number | null;
  /** Whether popularity and points are provisional or final. */
  scoreStatus: ScoreStatus;
  explanation: string;
}

export interface ReviewItem extends AnswerFeedback {
  prompt: string;
  category: string;
  provisionalPoints: number;
  finalPoints: number | null;
}

export type PlayStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";

export interface PlayState {
  game: GameMeta;
  dateKey: string;
  status: PlayStatus;
  totalQuestions: number;
  scoring: {
    timeLimitMs: number;
    maxPointsPerQuestion: number;
    maxChallengeScore: number;
    rarityGamma: number;
  };
  /** Best currently known score: provisional during the window, final afterwards. */
  score: number;
  provisionalScore: number;
  finalScore: number | null;
  scoreStatus: ScoreStatus;
  isFinalized: boolean;
  isClosed: boolean;
  correctCount: number;
  answeredCount: number;
  currentQuestionIndex: number;
  questionStartedAt: string | null;
  serverNow: string;
  remainingMs: number | null;
  question: PublicQuestion | null;
  feedback: AnswerFeedback | null;
  completedAt: string | null;
  rank: number | null;
  review: ReviewItem[] | null;
}

export interface ChallengeCard {
  game: GameMeta;
  dateKey: string;
  status: PlayStatus;
  score: number;
  provisionalScore: number;
  finalScore: number | null;
  scoreStatus: ScoreStatus;
  isFinalized: boolean;
  correctCount: number;
  totalQuestions: number;
  rank: number | null;
  maxScore: number;
  currentQuestionIndex: number;
  answeredCount: number;
}

export interface CombinedSummary {
  dateKey: string;
  completedCount: number;
  finalizedCount: number;
  totalGames: number;
  allCompleted: boolean;
  allFinalized: boolean;
  totalScore: number;
  provisionalScore: number;
  scoreStatus: ScoreStatus;
  totalCorrect: number;
  totalQuestions: number;
  maxScore: number;
  rank: number | null;
}

export interface GameLeaderboardRow {
  rank: number;
  playerId: string;
  handle: string;
  displayName: string;
  score: number;
  provisionalScore: number;
  finalScore: number | null;
  correctCount: number;
  totalQuestions: number;
  timeMs: number | null;
  isCurrentPlayer: boolean;
}

export interface CombinedLeaderboardRow {
  rank: number;
  playerId: string;
  handle: string;
  displayName: string;
  score: number;
  correctCount: number;
  totalQuestions: number;
  completedCount: number;
  totalGames: number;
  isCurrentPlayer: boolean;
}

export interface GameLeaderboard {
  game: GameMeta;
  dateKey: string;
  rows: GameLeaderboardRow[];
  currentPlayerRank: number | null;
  totalPlayers: number;
  scoreStatus: ScoreStatus;
  isFinalized: boolean;
}

export interface CombinedLeaderboard {
  dateKey: string;
  rows: CombinedLeaderboardRow[];
  currentPlayerRank: number | null;
  totalPlayers: number;
  completedCount: number;
  totalGames: number;
  maxScore: number;
  rule: string;
  scoreStatus: ScoreStatus;
  isFinalized: boolean;
}

export interface LeaderboardPayload {
  dateKey: string;
  isToday: boolean;
  combined: CombinedLeaderboard;
  games: Record<GameId, GameLeaderboard>;
}
