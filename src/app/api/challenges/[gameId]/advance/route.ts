import { NextResponse } from "next/server";
import {
  requireApiPlayer,
  apiError,
  requireGameId,
  resolveDateKey,
} from "@/server/api";
import { advanceAttempt } from "@/server/attempts";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ gameId: string }> },
) {
  try {
    const { gameId } = await params;
    const player = await requireApiPlayer();
    const state = await advanceAttempt(
      player.id,
      resolveDateKey(request),
      requireGameId(gameId),
    );
    return NextResponse.json({ state });
  } catch (error) {
    return apiError(error);
  }
}
