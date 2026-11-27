import { prisma } from "@/lib/db";
import {
  findPlayerByHandle,
  listAdminPlayers,
  setPlayerRole,
  type RoleActor,
} from "@/server/player-roles";

function usage(): void {
  console.log(`OUTLIER admin roles

Usage:
  npm run admin -- grant <handle> [--by <handle>] [--reason "text"]
  npm run admin -- revoke <handle> [--by <handle>] [--reason "text"]
  npm run admin -- list

Roles are stored on the player account. --by records which existing admin
performed the change; omitted changes are attributed to "system".`);
}

function readFlag(args: string[], name: string): string | null {
  const flag = `--${name}`;
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : null;
}

async function resolveActor(handle: string | null): Promise<RoleActor | null> {
  if (!handle) return null;
  const actor = await findPlayerByHandle(handle);
  if (!actor) {
    throw new Error(`--by actor "${handle}" does not exist.`);
  }
  return actor;
}

async function main(): Promise<void> {
  const [command, handle, ...rest] = process.argv.slice(2);

  if (!command || command === "help" || command === "--help") {
    usage();
    return;
  }

  if (command === "list") {
    const admins = await listAdminPlayers();
    if (admins.length === 0) {
      console.log("No admin accounts. Grant one with: npm run admin -- grant <handle>");
      return;
    }
    console.table(
      admins.map((player) => ({
        handle: player.handle,
        displayName: player.displayName,
        grantedSince: player.createdAt.toISOString(),
      })),
    );
    return;
  }

  if (command !== "grant" && command !== "revoke") {
    usage();
    process.exitCode = 1;
    return;
  }

  if (!handle) {
    throw new Error(`${command} requires a player handle.`);
  }

  const actor = await resolveActor(readFlag(rest, "by"));
  const reason = readFlag(rest, "reason") ?? undefined;
  const role = command === "grant" ? "ADMIN" : "PLAYER";
  const result = await setPlayerRole({ handle, role, actor, reason });

  if (!result.changed) {
    console.log(`${result.player.handle} already has role ${result.player.role}.`);
    return;
  }

  console.log(
    `${result.player.handle} is now ${result.player.role} (audited as ${
      actor?.handle ?? "system"
    }).`,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
