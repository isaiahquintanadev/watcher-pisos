import "dotenv/config";
import { setTimeout as sleep } from "node:timers/promises";
import { readFile, writeFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { ensureDefaultSearchConfig } from "@/lib/search-config";
import { closeInterruptedScans, concurrency, recordScanFailure, runAgency, schedulerLock, slowCrawlDelay } from "@/worker/run";

async function diskAllowsScan() {
  const path = process.env.WATCHER_OPS_PATH;
  if (!path) return true;
  try {
    const data = JSON.parse(await readFile(`${path}/host.json`, "utf8")) as { diskPercent: number; diskFreeBytes: number };
    return data.diskPercent < 90 && data.diskFreeBytes >= 2 * 1024 ** 3;
  } catch {
    return true;
  }
}

async function main() {
  const lock = await schedulerLock();
  if (!lock) return;
  await ensureDefaultSearchConfig();
  await closeInterruptedScans();
  const running = new Map<string, boolean>();
  let amurizaRunning = false;
  let stopping = false;
  let capacity = concurrency();
  let capacityAt = 0;
  process.on("SIGTERM", () => { stopping = true; });
  while (!stopping) {
    try {
      if (Date.now() >= capacityAt) {
        const settings = await prisma.operationStatus.findUnique({ where: { key: "settings" } });
        const value = (settings?.value as { concurrency?: number } | null)?.concurrency;
        capacity = value && Number.isInteger(value) && value >= 1 && value <= 3 ? value : concurrency();
        capacityAt = Date.now() + 60_000;
      }
      const slots = capacity - running.size;
      if ((slots > 0 || !amurizaRunning) && await diskAllowsScan()) {
        const now = new Date();
        if (!amurizaRunning) {
          // La espera entre páginas de Amuriza no ocupa plazas del planificador general.
          const amuriza = await prisma.watchSource.findFirst({
            where: { key: "amuriza", isActive: true, OR: [{ nextScanAt: null }, { nextScanAt: { lte: now } }] },
          });
          if (amuriza) {
            amurizaRunning = true;
            void runAgency(amuriza).catch(() => recordScanFailure(amuriza)).catch(() => {
              console.error("No se pudo guardar el resultado de amuriza");
            }).finally(() => { amurizaRunning = false; });
          }
        }
        let slowRunning = [...running.values()].includes(true);
        const due = slots > 0 ? await prisma.watchSource.findMany({
          where: {
            isActive: true, key: { notIn: ["amuriza", ...running.keys()] },
            crawlDelaySeconds: slowRunning ? { lt: slowCrawlDelay } : undefined,
            OR: [
              { nextScanAt: null }, { nextScanAt: { lte: now } },
            ],
          },
          orderBy: [{ manualRequestedAt: { sort: "asc", nulls: "last" } }, { nextScanAt: { sort: "asc", nulls: "first" } }, { key: "asc" }],
          take: slots,
        }) : [];
        for (const source of due) {
          const slow = source.crawlDelaySeconds >= slowCrawlDelay;
          if (slow && slowRunning) continue;
          slowRunning ||= slow;
          running.set(source.key, slow);
          void runAgency(source).catch(() => recordScanFailure(source)).catch(() => {
            console.error(`No se pudo guardar el resultado de ${source.key}`);
          }).finally(() => running.delete(source.key));
        }
      }
      await writeFile("/tmp/watcher-crawler-heartbeat", "");
      await sleep(6000);
    } catch {
      console.error("El planificador no pudo consultar PostgreSQL");
      await sleep(15_000);
    }
  }
  while (running.size || amurizaRunning) await sleep(250);
  await lock.end();
}

main().catch(() => { process.exitCode = 1; }).finally(() => prisma.$disconnect());
