import { NextResponse } from "next/server";
import { nextUtcReset } from "@/lib/dates";
import { requireApiPlayer, apiError, resolveDateKey } from "@/server/api";
import { getDashboardData } from "@/server/dashboard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const player = await requireApiPlayer();
    const dateKey = resolveDateKey(request);
    const data = await getDashboardData(player.id, dateKey);
    return NextResponse.json({
      ...data,
      resetAt: nextUtcReset().toISOString(),
    });
  } catch (error) {
    return apiError(error);
  }
}
