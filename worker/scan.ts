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
    let incomplete = false;
    const size = concurrency();
    for (let index = 0; index < sources.length; index += size) {
      const results = await Promise.all(sources.slice(index, index + size).map(async (source) => {
        if (source.nextScanAt && source.nextScanAt > new Date() && source.consecutiveErrors) return null;
        return runAgency(source).catch(async () => { await recordScanFailure(source); return null; });
      }));
      incomplete ||= results.some((result) => !result || ["PARTIAL", "UNREACHABLE", "PERSISTENT_ERROR"].includes(result.result));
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
