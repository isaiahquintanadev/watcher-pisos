import { load } from "cheerio";
import { amurizaCatalog } from "@/lib/agency-catalogs";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { parseCatalogCards } from "./catalog-cards";

export const amurizaMaxPages = 8;

export async function fetchAmurizaPages(
  config: Pick<ActiveSearchConfig, "zones">,
  savePage: (listings: NormalizedListing[], observed: number, page: number) => Promise<void>,
) {
  // El filtro de Erandio incluye Astrabudua. Las dos localidades comparten el mismo índice.
  const index = new URL(amurizaCatalog.listingUrl);
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; page <= amurizaMaxPages; page += 1) {
    if (page > 1) index.searchParams.set("page", String(page));
    const $ = load(await fetchHtmlWithTimeout(index.href, { headers: { Accept: "text/html,application/xhtml+xml" } }));
    const count = $("#s_list_head .s-list-head-count").text().trim().match(/^(\d+(?:[.\s]\d{3})*)\s+inmuebles?\b/i)?.[1];
    const advertised = count === undefined ? undefined : Number(count.replace(/\D/g, ""));
    const { listings, errors, empty } = parseCatalogCards($, index, amurizaCatalog, config);
    if (page === 1 && !listings.length && (advertised === 0 || empty)) {
      await savePage([], 0, page);
      return;
    }

    const fresh = new Map<string, NormalizedListing>();
    for (const listing of listings) {
      if (seen.has(listing.externalId)) continue;
      fresh.set(listing.externalId, listing);
      seen.add(listing.externalId);
    }
    await savePage([...fresh.values()].filter((listing) => listing.zoneSlug !== "sin-zona"), seen.size, page);
    if (errors || !fresh.size) throw new Error("Amuriza devolvió fichas incompletas o repetidas");
    if (advertised === undefined) throw new Error("Amuriza no publicó el total de fichas de la búsqueda");
    total ??= advertised;
    if (advertised !== total) throw new Error("Cambió el total del catálogo de Amuriza durante el rastreo");
    if (seen.size === total) return;
    if (seen.size > total) throw new Error("Amuriza devolvió más fichas de las anunciadas");

    const next = $("#results_list a.page-next[href]").first().attr("href");
    if (!next) throw new Error(`Amuriza publicó ${total} fichas y se comprobaron ${seen.size}`);
    const link = new URL(next, index);
    if (link.origin !== index.origin || link.pathname !== index.pathname ||
        link.searchParams.get("page") !== String(page + 1)) {
      throw new Error("Amuriza devolvió un enlace de paginación inesperado");
    }
  }
  throw new Error("Amuriza superó el límite de páginas de la comprobación");
}
