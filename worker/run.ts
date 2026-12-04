import { Client } from "pg";
import type { ScanResult, WatchSource } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { inCrawl, newCrawl } from "@/lib/fetch-html";
import { markMissingListingsUnavailable, upsertListing } from "@/lib/listings";
import { enqueueAgencyEvents } from "@/lib/notification-queue";
import { getActiveSearchConfig } from "@/lib/search-config";
import { scanAgency, tracksAbsence } from "@/worker/sources/local-real-estate";
import { runAmuriza } from "./run-amuriza";

const minute = 60_000;
export const concurrency = () => Math.min(3, Math.max(1, Math.floor(Number(process.env.CRAWL_CONCURRENCY) || 2)));
export const slowCrawlDelay = 60;
export const effectiveInterval = (source: WatchSource) => Math.max(source.scanIntervalMinutes, 10);

export function nextAgencyScan(source: WatchSource, success: boolean, retryAt: number, now: number) {
  const interval = effectiveInterval(source) * minute;
  const backoff = success ? interval : Math.min(24 * 60 * minute, interval * 2 ** Math.min(source.consecutiveErrors + 1, 8));
  return new Date(Math.max(now + backoff, retryAt));
}

export async function schedulerLock() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000, keepAlive: true });
  client.on("error", () => {
    console.error("Se perdió el bloqueo de planificación");
    process.exit(1);
  });
  await client.connect();
  const result = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(621701, 2) AS locked");
  if (result.rows[0].locked) return client;
  await client.end();
  return null;
}

export async function runAgency(source: WatchSource) {
  if (source.key === "amuriza") {
    return runAmuriza(source, effectiveInterval(source), (success, retryAt, now) => nextAgencyScan(source, success, retryAt, now));
  }
  const run = await prisma.scanRun.create({ data: { source: source.key } });
  // Reserva el siguiente turno incluso si el proceso se interrumpe.
  await prisma.watchSource.update({
    where: { id: source.id },
    data: { nextScanAt: new Date(Date.now() + effectiveInterval(source) * minute), manualRequestedAt: null },
  });
  // Irizar anuncia cuatro minutos entre peticiones y se consulta por municipio.
  const minutes = source.key === "irizar" ? 36 : source.crawlDelaySeconds >= slowCrawlDelay ? 18 : undefined;
  const crawl = newCrawl(source.baseUrl, source.crawlDelaySeconds, minutes);
  const config = await getActiveSearchConfig();
  const { listings, recognizedCount } = await inCrawl(crawl, () => scanAgency(source.key, config)).catch((error: unknown) => {
    crawl.issue ||= error instanceof Error ? error.message : "Error al comprobar la agencia";
    return { listings: [], recognizedCount: 0 };
  });
  if (!recognizedCount && !crawl.recognizedDetails && !crawl.verifiedEmpty && !crawl.issue &&
      !["irizar", "inmohappy"].includes(source.key)) {
    crawl.issue = "No se pudo reconocer el inventario de la agencia";
  }
  const done = new Date();
  const issue = crawl.issue.slice(0, 250);
  const trusted = !issue;
  const foundCount = listings.length;

  const stats = await prisma.$transaction(async (db) => {
    const eventIds: string[] = [];
    let createdCount = 0;
    for (const listing of listings) {
      const result = await upsertListing(listing, db, trusted ? done : undefined);
      if (result.created) createdCount += 1;
      if (!result.created || !listing.suppressDetectedNotification) eventIds.push(...result.eventIds);
    }
    for (const [url, matched] of crawl.checkpoints) {
      await db.crawlDetail.upsert({
        where: { source_url: { source: source.key, url } },
        create: { source: source.key, url, matched, checkedAt: done },
        update: { matched, checkedAt: done },
      });
    }
    const removed = trusted && foundCount > 0 && source.baselineReady && tracksAbsence.has(source.key)
      ? await markMissingListingsUnavailable(source.key, listings.map((listing) => listing.externalId), config.zones.map((zone) => zone.slug), db, done)
      : [];
    eventIds.push(...removed.map((event) => event.id));
    if (source.baselineReady) await enqueueAgencyEvents(db, run.id, eventIds);
    const errors = trusted ? 0 : source.consecutiveErrors + 1;
    const result: ScanResult = trusted
      ? (createdCount ? "NEW_LISTINGS" : "NO_NEWS")
      : (errors >= 3 && !crawl.exhausted ? "PERSISTENT_ERROR" : crawl.successes ? "PARTIAL" : "UNREACHABLE");
    const counts = { foundCount, createdCount, updatedCount: foundCount - createdCount, unavailableCount: removed.length };
    const observed = Math.max(recognizedCount, crawl.recognizedDetails);
    const extractionErrors = Math.max(crawl.extractionErrors, Number(Boolean(issue)));
    await db.scanRun.update({ where: { id: run.id }, data: {
      ...counts, result, ok: trusted, finishedAt: done, errorMessage: issue || null,
      sourceStats: {
        requests: crawl.requests, observed, extractionErrors,
        partial: Boolean(issue), retryAt: crawl.retryAt || null, delaySeconds: crawl.delay / 1000,
      },
    } });
    await db.watchSource.update({ where: { id: source.id }, data: {
      consecutiveErrors: errors, lastResult: result, lastSuccessAt: trusted ? done : undefined,
      baselineReady: source.baselineReady || trusted,
      nextScanAt: nextAgencyScan(source, trusted, crawl.retryAt, done.getTime()),
    } });
    return { result, observed, extractionErrors, ...counts };
  }, { timeout: 45_000 });

  console.log(`${source.key} · ${stats.result} · ${stats.observed} extraídos · ${foundCount} en zona · ${stats.createdCount} nuevos · ${stats.updatedCount} existentes · ${stats.extractionErrors} errores · ${Math.round((+done - +run.startedAt) / 1000)} s${issue ? ` · ${issue}` : ""}`);
  return stats;
}

export async function recordScanFailure(source: WatchSource) {
  const now = new Date();
  const result = source.consecutiveErrors >= 2 ? "PERSISTENT_ERROR" : "UNREACHABLE";
  await prisma.$transaction([
    prisma.scanRun.updateMany({
      where: { source: source.key, finishedAt: null },
      data: { finishedAt: now, result, errorMessage: "No se pudo completar o guardar la comprobación" },
    }),
    prisma.watchSource.update({ where: { id: source.id }, data: {
      lastResult: result, consecutiveErrors: { increment: 1 }, nextScanAt: nextAgencyScan(source, false, 0, +now),
    } }),
  ]);
}

export async function closeInterruptedScans() {
  await prisma.scanRun.updateMany({
    where: { finishedAt: null },
    data: { finishedAt: new Date(), result: "UNREACHABLE", errorMessage: "El rastreador se reinició durante la comprobación" },
  });
}
