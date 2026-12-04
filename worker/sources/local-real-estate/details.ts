import { currentCrawl, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import { prisma } from "@/lib/prisma";

export async function readDetails(
  source: string,
  urls: string[],
  parse: (url: string) => Promise<NormalizedListing | null>,
) {
  const crawl = currentCrawl();
  const unique = [...new Set(urls)];
  const now = Date.now();
  const result: NormalizedListing[] = [];
  if (unique.length === 0) partialCrawl("No se encontraron enlaces de fichas en el índice");
  const [stored, checkpoints] = crawl && unique.length ? await Promise.all([
    prisma.listing.findMany({ where: { source, url: { in: unique } }, include: { zone: { select: { slug: true } } } }),
    prisma.crawlDetail.findMany({
      where: { source, url: { in: unique }, checkedAt: { gte: new Date(now - 24 * 3_600_000) } },
    }),
  ]) : [[], []];
  const byUrl = new Map(stored.map((listing) => [listing.url, listing]));
  const known = new Map(checkpoints.map((check) => [check.url, check]));

  for (const url of unique) {
    const listing = byUrl.get(url);
    const checked = known.get(url);
    if (checked && (!checked.matched || (listing?.zone && listing.status === "ACTIVE" &&
        now - checked.checkedAt.getTime() < 3 * 3_600_000))) {
      if (crawl) crawl.recognizedDetails += 1;
      if (checked.matched && listing?.zone) result.push({
        source: listing.source, externalId: listing.externalId, url,
        title: listing.title, zoneName: listing.zoneName, zoneSlug: listing.zone.slug,
        cached: true,
      });
      continue;
    }
    if (crawl?.stopped) continue;
    try {
      const detail = await parse(url);
      if (!detail) {
        partialCrawl("No se pudo identificar una ficha del índice");
        continue;
      }
      result.push(detail);
      if (crawl) {
        crawl.recognizedDetails += 1;
        crawl.checkpoints.set(url, detail.zoneSlug !== "sin-zona");
      }
    } catch (error) {
      partialCrawl(error instanceof Error ? error.message : "Error al leer una ficha");
    }
  }
  return result;
}
