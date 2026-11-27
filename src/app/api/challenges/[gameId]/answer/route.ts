import { NextResponse } from "next/server";
import { answerSchema } from "@/lib/validation";
import {
  requireApiPlayer,
  apiError,
  requireGameId,
  readJson,
  resolveDateKey,
} from "@/server/api";
import { suggestAnswerSpelling, submitAnswer } from "@/server/attempts";
import { ServiceError } from "@/server/errors";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ gameId: string }> },
) {
  try {
    const { gameId } = await params;
    const player = await requireApiPlayer();
    const resolvedGameId = requireGameId(gameId);
    const dateKey = resolveDateKey(request);

    const parsed = answerSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new ServiceError(
        "INVALID_ANSWER",
        400,
        parsed.error.issues[0]?.message ?? "Invalid answer payload.",
      );
    }

    const { questionIndex, answer, confirmSpelling } = parsed.data;

    // A near miss returns a "did you mean" option and does not consume the
    // question, so the player can fix the spelling first.
    if (!confirmSpelling) {
      const suggestion = await suggestAnswerSpelling(
        player.id,
        dateKey,
        resolvedGameId,
        questionIndex,
        answer,
      );
      if (suggestion) {
        return NextResponse.json({ suggestion });
      }
    }

    const state = await submitAnswer(
      player.id,
      dateKey,
      resolvedGameId,
      questionIndex,
      answer,
    );

    return NextResponse.json({ state });
  } catch (error) {
    return apiError(error);
  }
}
