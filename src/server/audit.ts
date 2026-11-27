import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

export const AUDIT_ACTIONS = {
  scoringView: "admin.scoring.view",
  roleGrant: "admin.role.grant",
  roleRevoke: "admin.role.revoke",
} as const;

export interface AuditEventInput {
  actorId?: string | null;
  actorHandle: string;
  action: string;
  target?: string | null;
  metadata?: Record<string, unknown> | null;
  at?: Date;
}

export interface AuditEvent {
  id: string;
  actorId: string | null;
  actorHandle: string;
  action: string;
  target: string | null;
  metadata: string | null;
  createdAt: Date;
}

/**
 * Append-only audit write. There is intentionally no update or delete helper:
 * the trail is evidence, so application code only ever adds to it.
 */
export async function recordAuditEvent(
  input: AuditEventInput,
  client: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<AuditEvent> {
  return client.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      actorHandle: input.actorHandle,
      action: input.action,
      target: input.target ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      createdAt: input.at ?? new Date(),
    },
  });
}

export async function listAuditEvents(limit = 50): Promise<AuditEvent[]> {
  return prisma.auditLog.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(limit, 1), 200),
  });
}
