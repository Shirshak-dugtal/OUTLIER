import { NextResponse } from "next/server";
import { getSessionPlayer } from "@/lib/auth";
import { isGameId, type GameId } from "@/lib/games";
import { currentDateKey, parseDateKey } from "@/lib/dates";
import { ServiceError } from "@/server/errors";

export async function requireApiPlayer() {
  const player = await getSessionPlayer();
  if (!player) {
    throw new ServiceError("UNAUTHORIZED", 401, "Sign in to play OUTLIER.");
  }
  return player;
}

export function requireGameId(value: string): GameId {
  if (!isGameId(value)) {
    throw new ServiceError("UNKNOWN_GAME", 404, "Unknown game.");
  }
  return value;
}

export function resolveDateKey(request: Request): string {
  const date = new URL(request.url).searchParams.get("date");
  if (!date) return currentDateKey();
  try {
    parseDateKey(date);
    return date;
  } catch {
    throw new ServiceError("INVALID_DATE", 400, "Date must be a valid YYYY-MM-DD value.");
  }
}

export function apiError(error: unknown): NextResponse {
  if (error instanceof ServiceError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }
  console.error("[outlier] API error", error);
  return NextResponse.json(
    { error: "Something went wrong. Please try again.", code: "INTERNAL" },
    { status: 500 },
  );
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
