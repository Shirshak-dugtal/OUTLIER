import { finalizeDueChallenges } from "@/server/finalization";
import { prisma } from "@/lib/db";

async function main() {
  const dates = await finalizeDueChallenges();
  console.log(
    dates === 0
      ? "No closed challenges were waiting for finalisation."
      : `Finalised ${dates} closed arena date${dates === 1 ? "" : "s"}.`,
  );
}

main()
  .catch((error) => {
    console.error("Finalisation failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
