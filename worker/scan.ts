import "dotenv/config";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSearchConfig } from "@/lib/search-config";
import { closeInterruptedScans, concurrency, recordScanFailure, runAgency, schedulerLock } from "@/worker/run";

async function main() {
  await ensureDefaultSearchConfig();
  const key = process.argv[2];
  const sources = await prisma.watchSource.findMany({ where: { isActive: true, key } });
  if (!sources.length) throw new Error("No hay agencias activas para comprobar");
  const lock = await schedulerLock();
  if (!lock) {
    // Conserva cualquier espera exigida por una agencia.
    await prisma.watchSource.updateMany({ where: { id: { in: sources.map((source) => source.id) } }, data: { manualRequestedAt: new Date() } });
    console.log("Comprobación solicitada al planificador de agencias");
    return;
  }
  try {
    await closeInterruptedScans();
    const scan = async (source: (typeof sources)[number]) => {
      if (source.nextScanAt && source.nextScanAt > new Date() && source.consecutiveErrors) return null;
      return runAgency(source).catch(async () => { await recordScanFailure(source); return null; });
    };
    const failed = (result: Awaited<ReturnType<typeof scan>>) =>
      !result || ["PARTIAL", "UNREACHABLE", "PERSISTENT_ERROR"].includes(result.result);
    const amuriza = sources.find((source) => source.key === "amuriza");
    const amurizaScan = amuriza ? Promise.allSettled([scan(amuriza)]) : Promise.resolve([]);
    const regular = sources.filter((source) => source.key !== "amuriza");
    let incomplete = false;
    const size = concurrency();
    try {
      for (let index = 0; index < regular.length; index += size) {
        const results = await Promise.all(regular.slice(index, index + size).map(scan));
        incomplete ||= results.some(failed);
      }
    } finally {
      const results = await amurizaScan;
      incomplete ||= results.some((result) => result.status === "rejected" || failed(result.value));
    }
    if (incomplete) process.exitCode = 1;
  } finally {
    await lock.end();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
