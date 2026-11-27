import type { Player } from "@prisma/client";

export type PlayerRole = "PLAYER" | "ADMIN";

export const ADMIN_ROLE: PlayerRole = "ADMIN";

/**
 * Role-based admin authority. Roles live on the player row and are managed by
 * trusted operators through `npm run admin -- grant|revoke`; application users
 * cannot change their own role.
 */
export function isAdminPlayer(player: Pick<Player, "role">): boolean {
  return player.role === ADMIN_ROLE;
}

export function isPlayerRole(value: string): value is PlayerRole {
  return value === "PLAYER" || value === "ADMIN";
}
