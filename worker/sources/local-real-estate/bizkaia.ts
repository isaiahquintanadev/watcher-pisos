import { load } from "cheerio";
import type { AgencyCatalog } from "@/lib/agency-catalogs";
import { currentCrawl, fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import { findCatalogZone, type ActiveSearchConfig } from "@/lib/search-config";
import { parseCatalogCards } from "./catalog-cards";

type Results = { success?: boolean; data?: { html?: string; found_posts?: number; max_pages?: number; current_page?: number } };

export async function fetchBizkaiaListings(source: AgencyCatalog, config: ActiveSearchConfig) {
  const index = new URL(config.sources.find(({ key }) => key === source.key)?.listingUrl ?? source.listingUrl);
  const html = await fetchHtmlWithTimeout(index.href, {});
  const nonce = html.match(/inmueblesBuscador\s*=\s*\{[^\n]*?"nonce"\s*:\s*"([a-f0-9]+)"/i)?.[1];
  if (!nonce) throw new Error("No se reconoció el buscador público de Inmobiliaria Bizkaia");

  const $ = load(html);
  const zones = $('select[name="zona"] option[value]').toArray().flatMap((element) => {
    const option = $(element);
    const value = option.attr("value");
    return value && findCatalogZone(option.text(), "", config) ? [value] : [];
  });
  if (!zones.length) throw new Error("El buscador no muestra zonas configuradas");

  const listings = new Map<string, NormalizedListing>();
  const endpoint = new URL("/wp-admin/admin-ajax.php", index);
  for (const zone of zones) {
    let seen = 0;
    for (let page = 1; page <= 4; page += 1) {
      const body = await fetchHtmlWithTimeout(endpoint.href, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Requested-With": "XMLHttpRequest",
          Referer: index.href,
        },
        body: new URLSearchParams({ action: "buscar_inmuebles", nonce, zona: zone, page: String(page), per_page: "12" }),
      }).catch(() => undefined);
      if (!body) return [...listings.values()];
      let response: Results;
      try {
        response = JSON.parse(body);
      } catch {
        partialCrawl("El buscador público devolvió un resultado inválido");
        return [...listings.values()];
      }
      const data = response?.data;
      if (!response?.success || typeof data?.html !== "string" ||
          typeof data.found_posts !== "number" || typeof data.max_pages !== "number" || data.current_page !== page) {
        partialCrawl("El buscador público no confirmó la página de resultados");
        return [...listings.values()];
      }
      if (data.found_posts === 0 && page === 1) break;
      const results = parseCatalogCards(load(data.html), index, source, config);
      seen += results.listings.length;
      for (const listing of results.listings) listings.set(listing.externalId, listing);
      if (results.errors) partialCrawl("Tarjetas ausentes o incompletas en el buscador", results.errors);
      if (page >= data.max_pages) {
        if (seen !== data.found_posts) partialCrawl("El buscador devolvió menos anuncios de los indicados");
        break;
      }
      if (page === 4) partialCrawl("El buscador supera el límite de páginas de la comprobación");
    }
  }
  const crawl = currentCrawl();
  if (crawl && !listings.size && !crawl.issue) crawl.verifiedEmpty = true;
  return [...listings.values()];
}
