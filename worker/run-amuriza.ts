import type { ScanResult, WatchSource } from "@/generated/prisma/client";
import { amurizaCatalog } from "@/lib/agency-catalogs";
import { inCrawl, newCrawl } from "@/lib/fetch-html";
import { upsertListing } from "@/lib/listings";
import { enqueueAgencyEvents } from "@/lib/notification-queue";
import { prisma } from "@/lib/prisma";
import { getActiveSearchConfig } from "@/lib/search-config";
import { amurizaMaxPages, fetchAmurizaPages } from "./sources/local-real-estate/amuriza";

export async function runAmuriza(
  source: WatchSource,
  interval: number,
  nextScan: (success: boolean, retryAt: number, now: number) => Date,
) {
  const previous = await prisma.scanRun.findFirst({
    where: { source: source.key, finishedAt: { not: null } },
    orderBy: { finishedAt: "desc" },
  });
  const run = await prisma.scanRun.create({ data: { source: source.key } });
  await prisma.watchSource.update({
    where: { id: source.id },
    data: { nextScanAt: new Date(Date.now() + interval * 60_000), manualRequestedAt: null },
  });
  const delay = Math.max(amurizaCatalog.crawlDelaySeconds, source.crawlDelaySeconds);
  const crawl = newCrawl(amurizaCatalog.listingUrl, delay, Math.min(interval, (amurizaMaxPages + 2) * delay / 60 + 2));
  const retryAt = (previous?.sourceStats as { retryAt?: number } | null)?.retryAt ?? 0;
  // Una interrupción puede ocurrir justo después de pedir una página.
  crawl.nextRequest = Math.max(previous?.finishedAt ? +previous.finishedAt + delay * 1000 : 0, retryAt);
  const config = await getActiveSearchConfig();
  let counts = { foundCount: 0, createdCount: 0, updatedCount: 0, unavailableCount: 0 };
  let observed = 0;
  let pages = 0;

  await inCrawl(crawl, () => fetchAmurizaPages(config, async (listings, observedSoFar, page) => {
    counts = await prisma.$transaction(async (db) => {
      const eventIds: string[] = [];
      let created = 0;
      for (const listing of listings) {
        const result = await upsertListing(listing, db);
        created += Number(result.created);
        eventIds.push(...result.eventIds);
      }
      if (source.baselineReady) await enqueueAgencyEvents(db, `${run.id}:p${page}`, eventIds);
      const progress = {
        ...counts, foundCount: counts.foundCount + listings.length, createdCount: counts.createdCount + created,
        updatedCount: counts.updatedCount + listings.length - created,
      };
      await db.scanRun.update({ where: { id: run.id }, data: {
        ...progress, sourceStats: { observed: observedSoFar, pages: page, requests: crawl.requests, delaySeconds: crawl.delay / 1000 },
      } });
      return progress;
    }, { timeout: 45_000 });
    observed = observedSoFar;
    pages = page;
    console.log(`amuriza · página ${page} · ${counts.foundCount} anuncios guardados en zona`);
  })).catch((error: unknown) => {
    crawl.issue ||= error instanceof Error ? error.message : "Error al comprobar Amuriza";
  });

  const done = new Date();
  const issue = crawl.issue.slice(0, 250);
  const trusted = !issue;
  const errors = trusted ? 0 : source.consecutiveErrors + 1;
  const result: ScanResult = trusted ? (counts.createdCount ? "NEW_LISTINGS" : "NO_NEWS") :
    pages ? "PARTIAL" : errors >= 3 && !crawl.exhausted ? "PERSISTENT_ERROR" : "UNREACHABLE";
  const extractionErrors = Math.max(crawl.extractionErrors, Number(Boolean(issue)));
  await prisma.$transaction([
    prisma.scanRun.update({ where: { id: run.id }, data: {
      ...counts, result, ok: trusted, finishedAt: done, errorMessage: issue || null,
      sourceStats: {
        observed, pages, requests: crawl.requests, extractionErrors, partial: !trusted,
        retryAt: crawl.retryAt || null, delaySeconds: crawl.delay / 1000,
      },
    } }),
    prisma.watchSource.update({ where: { id: source.id }, data: {
      baselineReady: source.baselineReady || trusted,
      lastSuccessAt: trusted ? done : undefined, lastResult: result, consecutiveErrors: errors,
      nextScanAt: nextScan(trusted, crawl.retryAt, +done),
    } }),
  ]);
  console.log(`amuriza · ${result} · ${observed} extraídos · ${counts.foundCount} en zona · ${counts.createdCount} nuevos · ${counts.updatedCount} existentes · ${extractionErrors} errores${issue ? ` · ${issue}` : ""}`);
  return { result, observed, extractionErrors, ...counts };
}
