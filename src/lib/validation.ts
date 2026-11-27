import { z } from "zod";
import { SCORING } from "@/lib/games";
import { MAX_ANSWER_LENGTH } from "@/lib/answers";

export const handleSchema = z
  .string()
  .trim()
  .min(3, "Handle must be at least 3 characters.")
  .max(20, "Handle must be 20 characters or fewer.")
  .regex(/^[a-zA-Z0-9_]+$/, "Use letters, numbers and underscores only.");

export const loginSchema = z.object({
  handle: handleSchema,
});

export const answerSchema = z.object({
  questionIndex: z
    .number()
    .int()
    .min(0)
    .max(SCORING.questionsPerChallenge - 1),
  answer: z
    .string()
    .trim()
    .max(MAX_ANSWER_LENGTH, `Answer must be ${MAX_ANSWER_LENGTH} characters or fewer.`),
  /** Set when the player keeps their own spelling after a spelling hint. */
  confirmSpelling: z.boolean().optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type AnswerInput = z.infer<typeof answerSchema>;
