import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Player } from "@prisma/client";
import { prisma } from "@/lib/db";

const COOKIE_NAME = "arena_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length > 0) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set in production");
  }
  return "outlier-development-only-secret";
}

function sign(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function createSessionToken(playerId: string): string {
  const payload = Buffer.from(playerId, "utf8").toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length > 0) return null;

  const expected = sign(payload);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return null;
  }

  const playerId = Buffer.from(payload, "base64url").toString("utf8");
  return playerId.length > 0 ? playerId : null;
}

export async function setSessionCookie(playerId: string): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, createSessionToken(playerId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionPlayer(): Promise<Player | null> {
  const store = await cookies();
  const playerId = verifySessionToken(store.get(COOKIE_NAME)?.value);
  if (!playerId) return null;
  return prisma.player.findUnique({ where: { id: playerId } });
}

export async function requirePlayer(): Promise<Player> {
  const player = await getSessionPlayer();
  if (!player) redirect("/login");
  return player;
}
