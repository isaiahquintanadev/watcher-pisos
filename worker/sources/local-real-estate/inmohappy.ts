import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import { findConfiguredZone, inferPropertyType, type ActiveSearchConfig } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

const defaultUrl = "https://inmohappy.com/leioa";
const headers = { Accept: "text/html", "Accept-Language": "es-ES,es;q=0.9" };
type Zone = ActiveSearchConfig["zones"][number];

export async function fetchInmoHappyListings(config: ActiveSearchConfig) {
  const index = config.sources.find((source) => source.key === "inmohappy")?.listingUrl ?? defaultUrl;
  const $ = cheerio.load(await fetchPage(index));
  const options = $('form[method="get"] select[name="inmzona"] option').toArray().flatMap((element) => {
    const value = $(element).attr("value") ?? "";
    const zone = findConfiguredZone($(element).text(), config);
    return zone && /^\d+$/.test(value) && value !== "0" ? [{ value, zone }] : [];
  });
  const result = new Map<string, NormalizedListing>();
  if (!options.length) partialCrawl("El buscador público no muestra zonas configuradas");
  for (const { value, zone } of options) {
    const url = new URL(index);
    url.search = new URLSearchParams({ mostrar: "1", tipoinmueble: "0", oprinmueble: "0", inmzona: value }).toString();
    const pages = await fetchAllPaginatedHtmls({
      initialUrl: url.href,
      fetchHtml: fetchPage,
      discoverPaginationUrls(html) {
        const $ = cheerio.load(html);
        return $(".pagination .page-item:not(.disabled) a.page-link[href]").toArray().flatMap((element) => {
          const href = $(element).attr("href");
          const page = href && new URL(href, url).searchParams.get("pag");
          if (!page || !/^\d+$/.test(page) || Number(page) < 2) return [];
          const next = new URL(url);
          next.searchParams.set("pag", page);
          return [next.href];
        });
      },
    });
    for (const html of pages) {
      for (const listing of parseInmoHappyCards(html, url, zone)) result.set(listing.externalId, listing);
    }
  }
  return [...result.values()];
}

export function parseInmoHappyCards(html: string, searchUrl: URL, zone: Zone) {
  const $ = cheerio.load(html);
  const listings: NormalizedListing[] = [];
  $(".tarjeta-inmueble").each((_, element) => {
    const card = $(element);
    const form = card.find("form");
    const office = form.find('input[name="cod1"]').val();
    const reference = form.find('input[name="cod2"]').val();
    const action = form.attr("action");
    const title = card.find(".tarjeta-inmueble-titulo").text().trim();
    if (!action || typeof office !== "string" || typeof reference !== "string" ||
      !/^\d+$/.test(office) || !/^\d+$/.test(reference) || !title) return;
    const url = new URL(action, searchUrl);
    if (url.origin !== searchUrl.origin || !url.pathname.endsWith("/ficha")) return;
    url.search = new URLSearchParams({ cod1: office, cod2: reference }).toString();
    const price = card.find(".precio").text().match(/([\d.,\s]+)\s*€/u)?.[1];
    const features = card.find(".tarjeta-inmueble-caracteristicas").text();
    const area = features.match(/(\d+)\s*m[²2]/u)?.[1];
    const rooms = features.match(/(\d+)\s*hab\./i)?.[1];
    const image = card.find(".tarjeta-inmueble-foto img").attr("src");
    listings.push({
      source: "inmohappy", externalId: `${office}-${reference}`, title, url: url.href,
      description: card.find(".tarjeta-inmueble-meta").text().trim() || undefined,
      zoneSlug: zone.slug, zoneName: zone.name, propertyType: inferPropertyType(title),
      price: price ? Number(price.replace(/\D/g, "")) : undefined,
      area: area ? Number(area) : undefined, rooms: rooms ? Number(rooms) : undefined,
      imageUrl: image ? new URL(image, searchUrl).href : undefined,
      hasElevator: /ascensor:\s*sí/i.test(features) || undefined,
    });
  });
  return listings;
}

function fetchPage(url: string) {
  return fetchHtmlWithTimeout(url, { headers });
}
