import { load, type CheerioAPI } from "cheerio";
import type { AgencyCatalog } from "@/lib/agency-catalogs";
import { currentCrawl, fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import { findCatalogZone, inferPropertyType, normalize, type ActiveSearchConfig } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

type Zones = Pick<ActiveSearchConfig, "zones">;
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const defaultHeaders = { Accept: "text/html,application/xhtml+xml" };

function httpsUrl(value: string | undefined, base: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && url.href.length <= 1800) return url;
  } catch {
    return undefined;
  }
}

function sameAgency(url: URL, other: URL) {
  return url.hostname.replace(/^www\./, "") === other.hostname.replace(/^www\./, "");
}

function priceInEuros(text: string) {
  const amount = text.match(/(?<![\p{L}\d])(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d{1,2})?\s*(?:€|EUR)/iu)?.[1] ??
    text.match(/(?:€|EUR)\s*(\d{1,3}(?:[.\s]\d{3})+|\d+)/i)?.[1];
  return amount ? Number(amount.replace(/\D/g, "")) : undefined;
}

function propertyType(title: string, path: string) {
  const leading = normalize(title).match(/^(?:(?:venta|alquiler)(?: de)?\s+)?(piso|atico|duplex|apartamento|chalet|casa|garaje|lonja|local|oficina|pabellon|degustacion|nave)s?\b/)?.[1];
  if (leading === "nave") return "pabellon";
  return leading ?? inferPropertyType(normalize(path).split("/").filter(Boolean).join(" ").replaceAll("-", " "));
}

export function parseCatalogCards($: CheerioAPI, pageUrl: URL, source: AgencyCatalog, config: Zones, rss = false) {
  const layout = source.layout;
  const cards = $(layout.cards);
  const listings: NormalizedListing[] = [];
  let errors = 0;
  for (const element of cards.toArray()) {
    const card = $(element);
    const field = (selector?: string) => selector ? clean(card.find(selector).first().text()) : "";
    const link = card.find(layout.link).first();
    const url = httpsUrl(rss ? clean(link.text()) : link.attr("href"), pageUrl.href);
    const location = field(layout.location);
    const slugTitle = url?.pathname.split("/").filter(Boolean).at(-1)?.replace(/-\d+$/, "").replaceAll("-", " ") ?? "";
    const title = field(layout.title) || clean(link.find("h1,h2,h3").first().text()) ||
      slugTitle.charAt(0).toUpperCase() + slugTitle.slice(1);
    if (!url || !sameAgency(url, pageUrl) || url.pathname === pageUrl.pathname || !title) {
      errors += 1;
      continue;
    }
    url.hash = "";
    const externalId = layout.id?.exec(layout.idElement ? card.find(layout.idElement).first().attr("id") ?? "" : url.pathname)?.[1] ??
      (layout.reference ? card.find(layout.reference).toArray().map((entry) => $(entry).text())
        .join(" ").match(/ref(?:erencia)?[\s.:#]+([a-z0-9_-]+)/i)?.[1] : undefined) ??
      url.pathname.replace(/\/$/, "") + url.search;
    const zone = findCatalogZone(location, title, config);
    const text = rss ? clean(field(layout.description).replace(/<sup>2<\/sup>/gi, "²")) : clean(card.text());
    const areaField = field(layout.area);
    const area = areaField.match(/^\d+(?:[,.]\d+)?$/)?.[0] ??
      (areaField || text).match(/(\d+(?:[,.]\d+)?)\s*m\s*(?:2|²)(?!\d)/i)?.[1];
    const roomText = layout.rooms ? card.find(layout.rooms).children().toArray().map((entry) => $(entry).text()).join(" ") : "";
    const bedroomIcon = card.find('[title="Habitaciones"]').first().get(0)?.prev;
    const rooms = field(layout.rooms).match(/^\d+$/)?.[0] ??
      (bedroomIcon?.type === "text" ? bedroomIcon.data.match(/\d+/)?.[0] : undefined) ??
      (roomText || field(layout.rooms) || text).match(/(\d+)\s*(?:hab(?:itaci[oó]n(?:es)?)?\b|dorm(?:itorio(?:s)?)?\b|bedrooms?\b)/i)?.[1] ??
      (layout.rooms ? field(layout.rooms).match(/(?:hab(?:itaciones)?|dormitorios)\D{0,6}(\d+)/i)?.[1] : undefined);
    const image = card.find(layout.image ?? "img").first();
    const imageUrl = ["data-src", "data-lazy-src", "src", ...(rss ? ["url"] : [])]
      .map((attribute) => httpsUrl(image.attr(attribute), pageUrl.href)).find(Boolean);
    const unavailable = /^(?:vendid[oa]|alquilad[oa])$/i.test(field(layout.availability));
    listings.push({
      source: source.key, externalId, url: url.href, title,
      description: rss ? text || undefined : [location, field(layout.description)].filter(Boolean).join(" · ") || undefined,
      imageUrl: imageUrl?.href, propertyType: propertyType(title, url.pathname),
      zoneSlug: zone?.slug ?? "sin-zona", zoneName: zone?.name ?? "Sin zona detectada",
      price: priceInEuros(field(layout.price) || text), area: area ? Math.round(Number(area.replace(",", "."))) : undefined,
      rooms: rooms ? Number(rooms) : undefined, status: unavailable ? "UNAVAILABLE" : undefined,
      suppressDetectedNotification: layout.recentBadge ? !card.find(layout.recentBadge).length : undefined,
    });
  }
  const emptyMarker = layout.empty ? $(layout.empty).first() : null;
  const emptyText = layout.emptyText ?? /\b(?:sin resultados|no (?:hay|se (?:han encontrado|encontraron)) (?:ning[uú]n )?(?:inmuebles?|propiedades|resultados)|no hay nada por aqu[ií])\b/i;
  const empty = Boolean(emptyMarker?.length && emptyText.test(clean(emptyMarker.text())));
  return { listings, errors: errors || (cards.length === 0 && !empty ? 1 : 0), empty: Boolean(empty && !cards.length) };
}

export async function fetchCatalogFeed(source: AgencyCatalog, config: ActiveSearchConfig) {
  const saved = config.sources.find(({ key }) => key === source.key);
  const index = new URL(saved?.listingUrl ?? source.listingUrl);
  const xml = await fetchHtmlWithTimeout(index.href, { headers: { Accept: "application/rss+xml,application/xml,text/xml" } });
  const $ = load(xml, { xml: true });
  const { listings, errors } = parseCatalogCards($, index, source, config, true);
  if (errors) partialCrawl("Entradas ausentes o incompletas en el RSS", errors);
  const items = new Map($("channel > item").toArray().map((entry) => [
    $(entry).find("link").text().trim(), Date.parse($(entry).find("pubDate").text()),
  ]));
  const types: Record<string, string> = { flat: "piso", garage: "garaje", office: "oficina", "business-premise": "local" };
  for (const listing of listings) {
    const path = new URL(listing.url).pathname;
    const kind = path.split("/")[2] ?? "";
    listing.externalId = /\/(\d+)\/\d+\/?$/.exec(path)?.[1] ?? listing.externalId;
    listing.propertyType = types[kind] ?? listing.propertyType;
    const published = items.get(listing.url);
    listing.suppressDetectedNotification = !published || (saved ? published < +saved.createdAt : false);
  }
  return listings;
}

export async function fetchCatalogListings(source: AgencyCatalog, config: ActiveSearchConfig) {
  const listingUrl = config.sources.find((entry) => entry.key === source.key)?.listingUrl ?? source.listingUrl;
  const initialUrls = [listingUrl, ...(source.extraUrls ?? [])];
  const listings = new Map<string, NormalizedListing>();
  const emptyIndexes = new Set<string>();
  for (const initialUrl of initialUrls) {
    const start = new URL(initialUrl);
    const pages = new Set<string>();
    await fetchAllPaginatedHtmls({
      initialUrl, maxPages: 12,
      fetchHtml: async (url) => {
        const html = await fetchHtmlWithTimeout(url, { headers: defaultHeaders });
        const $ = load(html);
        const { listings: pageListings, errors, empty } = parseCatalogCards($, new URL(url), source, config);
        for (const listing of pageListings) listings.set(listing.externalId, listing);
        if (errors) partialCrawl("Tarjetas ausentes o incompletas en el catálogo", errors);
        if (empty && url === start.href) emptyIndexes.add(initialUrl);
        const signature = pageListings.map(({ externalId }) => externalId).sort().join("|");
        if (signature && pages.has(signature)) partialCrawl("La paginación repitió los mismos anuncios");
        pages.add(signature);
        return html;
      },
      discoverPaginationUrls: (html, url) => {
        const $ = load(html);
        return $(source.layout.pagination ?? 'a[rel="next"]').toArray().flatMap((element) => {
          const next = httpsUrl($(element).attr("href"), url);
          if (!next || !sameAgency(next, start)) return [];
          for (const key of new Set(start.searchParams.keys())) {
            if (!next.searchParams.has(key)) {
              for (const value of start.searchParams.getAll(key)) next.searchParams.append(key, value);
            }
          }
          return [next.href];
        });
      },
    });
  }
  const crawl = currentCrawl();
  if (crawl && emptyIndexes.size === initialUrls.length && !listings.size) crawl.verifiedEmpty = true;
  return [...listings.values()];
}
