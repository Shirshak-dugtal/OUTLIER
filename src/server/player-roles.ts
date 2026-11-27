import type { Player, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AUDIT_ACTIONS, recordAuditEvent } from "@/server/audit";
import type { PlayerRole } from "@/lib/admin";

export interface RoleActor {
  id: string;
  handle: string;
}

export interface RoleChangeResult {
  changed: boolean;
  player: Pick<Player, "id" | "handle" | "role">;
}

function normalizeHandle(handle: string): string {
  return handle.trim().toLowerCase();
}

async function resolveActor(
  client: Prisma.TransactionClient,
  actor: RoleActor | null | undefined,
): Promise<RoleActor | null> {
  if (!actor) return null;
  const found = await client.player.findUnique({
    where: { id: actor.id },
    select: { id: true, handle: true },
  });
  return found ?? null;
}

/**
 * Grants or revokes an admin role. The role update and its audit entry are
 * written in one transaction so the trail cannot diverge from the account
 * state. CLI/bootstrap changes use the `system` actor and record the reason.
 */
export async function setPlayerRole(options: {
  handle: string;
  role: PlayerRole;
  actor?: RoleActor | null;
  reason?: string;
  now?: Date;
}): Promise<RoleChangeResult> {
  const handle = normalizeHandle(options.handle);
  const at = options.now ?? new Date();

  return prisma.$transaction(async (tx) => {
    const player = await tx.player.findUnique({
      where: { handle },
      select: { id: true, handle: true, role: true },
    });
    if (!player) {
      throw new Error(`No player with handle "${handle}".`);
    }

    const actor = await resolveActor(tx, options.actor);
    const action =
      options.role === "ADMIN" ? AUDIT_ACTIONS.roleGrant : AUDIT_ACTIONS.roleRevoke;

    if (player.role === options.role) {
      return { changed: false, player };
    }

    const updated = await tx.player.update({
      where: { id: player.id },
      data: { role: options.role },
      select: { id: true, handle: true, role: true },
    });

    await recordAuditEvent(
      {
        actorId: actor?.id ?? null,
        actorHandle: actor?.handle ?? "system",
        action,
        target: updated.handle,
        metadata: {
          previousRole: player.role,
          newRole: updated.role,
          reason: options.reason ?? null,
        },
        at,
      },
      tx,
    );

    return { changed: true, player: updated };
  });
}

export async function listAdminPlayers(): Promise<
  Pick<Player, "id" | "handle" | "displayName" | "role" | "createdAt">[]
> {
  return prisma.player.findMany({
    where: { role: "ADMIN" },
    orderBy: { handle: "asc" },
    select: {
      id: true,
      handle: true,
      displayName: true,
      role: true,
      createdAt: true,
    },
  });
}

export async function findPlayerByHandle(handle: string): Promise<RoleActor | null> {
  return prisma.player.findUnique({
    where: { handle: normalizeHandle(handle) },
    select: { id: true, handle: true },
  });
}
