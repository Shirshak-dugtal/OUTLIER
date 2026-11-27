import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isUniqueConstraintError } from "@/lib/db-errors";
import { setSessionCookie } from "@/lib/auth";
import { loginSchema } from "@/lib/validation";
import { apiError, readJson } from "@/server/api";
import { ServiceError } from "@/server/errors";

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        "INVALID_HANDLE",
        400,
        parsed.error.issues[0]?.message ?? "Enter a valid handle.",
      );
    }

    const rawHandle = parsed.data.handle.trim();
    const handle = rawHandle.toLowerCase();

    let player = await prisma.player.findUnique({ where: { handle } });
    if (!player) {
      try {
        player = await prisma.player.create({
          data: { handle, displayName: rawHandle },
        });
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error;
        player = await prisma.player.findUnique({ where: { handle } });
      }
    }

    if (!player) {
      throw new ServiceError("LOGIN_FAILED", 500, "Could not create your player session.");
    }

    await setSessionCookie(player.id);

    return NextResponse.json({
      ok: true,
      player: {
        id: player.id,
        handle: player.handle,
        displayName: player.displayName,
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
