import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSearchConfig } from "@/lib/search-config";
import { runScan } from "@/worker/run";

async function main() {
  await ensureDefaultSearchConfig();

  console.log("Worker periodico iniciado.");

  while (true) {
    try {
      await runScan();
    } catch (error) {
      console.error("El scan ha fallado:", error);
    }

    const intervalMinutes = await getScanIntervalMinutes();
    const intervalMs = intervalMinutes * 60 * 1000;
    console.log(`Proxima revision en ${intervalMinutes} minuto(s).`);
    await sleep(intervalMs);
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

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
