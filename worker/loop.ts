import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSearchConfig } from "@/lib/search-config";
import { runScan } from "@/worker/run";

async function main() {
  await ensureDefaultSearchConfig();

  console.log("Worker periodico iniciado.");

  while (true) {
    const startedAt = new Date();

    try {
      await runScan();
    } catch (error) {
      console.error("El scan ha fallado:", error);
    }

    const intervalMinutes = await getScanIntervalMinutes();
    console.log(`Proxima revision en ${intervalMinutes} minuto(s).`);
    await waitUntilNextScan(startedAt);
  }
}

async function getScanIntervalMinutes() {
  const settings = await prisma.searchSettings.findUnique({
    where: { id: "default" },
    select: { scanIntervalMinutes: true },
  });

  return Math.max(1, settings?.scanIntervalMinutes ?? 60);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntilNextScan(previousRunStartedAt: Date) {
  while (true) {
    const intervalMinutes = await getScanIntervalMinutes();
    const nextRunAt =
      previousRunStartedAt.getTime() + intervalMinutes * 60 * 1000;
    const remainingMs = nextRunAt - Date.now();

    if (remainingMs <= 0) {
      return;
    }

    await sleep(Math.min(remainingMs, 15_000));
  }
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
