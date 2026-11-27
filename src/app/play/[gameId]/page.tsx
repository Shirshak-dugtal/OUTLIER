import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentDateKey, isFutureDateKey, parseDateKey } from "@/lib/dates";
import { requirePlayer } from "@/lib/auth";
import { GAMES, isGameId } from "@/lib/games";
import { getPlayState } from "@/server/attempts";
import { PlayClient } from "@/components/PlayClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ gameId: string }>;
}): Promise<Metadata> {
  const { gameId } = await params;
  return {
    title: isGameId(gameId) ? `${GAMES[gameId].name} daily challenge` : "Daily challenge",
  };
}

export default async function PlayPage({
  params,
  searchParams,
}: {
  params: Promise<{ gameId: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { gameId } = await params;
  if (!isGameId(gameId)) notFound();

  const { date } = await searchParams;
  let dateKey = currentDateKey();
  if (date) {
    try {
      parseDateKey(date);
      if (isFutureDateKey(date)) notFound();
      dateKey = date;
    } catch {
      notFound();
    }
  }

  const player = await requirePlayer();
  const state = await getPlayState(player.id, dateKey, gameId);

  return <PlayClient initialState={state} />;
}
