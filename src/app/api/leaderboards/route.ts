import { NextResponse } from "next/server";
import { requireApiPlayer, apiError, resolveDateKey } from "@/server/api";
import { getLeaderboardPayload } from "@/server/leaderboards";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const player = await requireApiPlayer();
    const dateKey = resolveDateKey(request);
    const payload = await getLeaderboardPayload(dateKey, player.id);
    return NextResponse.json(payload);
  } catch (error) {
    return apiError(error);
  }
}
