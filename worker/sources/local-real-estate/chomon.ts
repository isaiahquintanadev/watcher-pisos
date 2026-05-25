import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType } from "@/lib/search-config";

const BASE_URL = "https://chomon.net/";
const DEFAULT_LISTING_URL = "https://chomon.net/comprar/";
const AJAX_URL = "https://chomon.net/wp-admin/admin-ajax.php";
const HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/json",
  "Accept-Language": "es-ES,es;q=0.9",
  "User-Agent": "Mozilla/5.0 watcher-pisos/0.1",
};

export async function fetchChomonListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "chomon");
  const listingUrl = source?.listingUrl || DEFAULT_LISTING_URL;
  const initialHtml = await fetchHtml(listingUrl);
  const maxPages = parseMaxPages(initialHtml);
  const detailUrls = new Set(parseDetailUrls(initialHtml, listingUrl));

  for (let page = 2; page <= maxPages; page += 1) {
    const html = await fetchAjaxPage(page, maxPages);

    for (const url of parseDetailUrls(html, listingUrl)) {
      detailUrls.add(url);
    }
  }

  const listings = await mapWithConcurrency([...detailUrls], 3, async (url) => parseDetail(await fetchHtml(url), url, config));
  return dedupe(listings);
}

function parseDetailUrls(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const urls = new Set<string>();

  $('a[href*="/inmueble/"]').each((_, element) => {
    const href = $(element).attr("href");

    if (href) {
      urls.add(new URL(href, baseUrl).toString());
    }
  });

  return [...urls];
}

function parseDetail(html: string, url: string, config: Pick<ActiveSearchConfig, "zones">) {
  const $ = cheerio.load(html);
  const bodyText = cleanText($("body").text());
  const title =
    cleanText($("h1").first().text()) ||
    cleanText($('meta[property="og:title"]').attr("content") ?? "") ||
    cleanText($("title").text());
  const description =
    cleanText($('meta[name="description"]').attr("content") ?? "") ||
    parseDescription(bodyText);
  const imageUrl =
    $('meta[property="og:image"]').attr("content") ??
    $("img[src*='/wp-content/uploads/']").first().attr("src");
  const zone = findConfiguredZone([title, description].filter(Boolean).join(" "), config);

  if (!title) {
    return null;
  }

  return {
    source: "chomon",
    externalId: new URL(url).pathname.replace(/^\/+|\/+$/g, ""),
    url,
    title,
    description: [title, description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, BASE_URL).toString() : undefined,
    propertyType: inferPropertyType(`${title} ${bodyText}`),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price: parsePrice(bodyText),
    area: parseArea(bodyText),
    rooms: parseRooms(bodyText),
  } satisfies NormalizedListing;
}

async function fetchAjaxPage(page: number, maxPages: number) {
  const body = new URLSearchParams({
    action: "jet_smart_filters",
    provider: "epro-loop-builder/default",
    "query[jet_paged]": String(page),
    "defaults[post_status]": "publish",
    "defaults[post_type]": "inmueble",
    "defaults[orderby]": "post_date",
    "defaults[order]": "desc",
    "settings[widget_id]": "fdeb615",
    "settings[filtered_post_id]": "301",
    "props[max_num_pages]": String(maxPages),
    "props[page]": "1",
    paged: String(page),
  });
  const responseText = await fetchHtmlWithTimeout(AJAX_URL, {
    method: "POST",
    headers: {
      ...HEADERS,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Referer: DEFAULT_LISTING_URL,
      "X-Requested-With": "XMLHttpRequest",
    },
    body,
  });
  const response = JSON.parse(responseText) as { content?: string };

  if (!response.content) {
    throw new Error(`Chomon: la pagina AJAX ${page} no devolvio contenido`);
  }

  return response.content;
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, { headers: HEADERS }).catch((error) => {
    throw new Error(`Chomon: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function parseMaxPages(html: string) {
  const parsed = Number.parseInt(html.match(/"max_num_pages"\s*:\s*(\d+)/)?.[1] ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function parsePrice(text: string) {
  return parseInteger(text.match(/(?:PRECIO:)?\s*(\d[\d.\s]*)\s*(?:\u20ac|eur)/i)?.[1]);
}

function parseDescription(text: string) {
  const start = text.indexOf("PRECIO:");
  const end = text.indexOf("¡ME INTERESA!", start);

  if (start === -1 || end === -1) {
    return undefined;
  }

  return cleanText(text.slice(start, end).replace(/PRECIO:\s*\d[\d.\s]*(?:\u20ac|eur)/i, ""));
}

function parseArea(text: string) {
  return parseInteger(text.match(/(\d+)\s*m(?:2|\u00b2)/i)?.[1]);
}

function parseRooms(text: string) {
  return parseInteger(text.match(/(\d+)\s*(?:hab|habitacion|habitaciones|dormitorios)/i)?.[1]);
}

function parseInteger(value?: string) {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value.replace(/\D/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function dedupe(listings: Array<NormalizedListing | null>) {
  const byId = new Map<string, NormalizedListing>();

  for (const listing of listings) {
    if (listing) {
      byId.set(listing.externalId, listing);
    }
  }

  return [...byId.values()];
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<R>,
) {
  const results: R[] = [];

  for (let index = 0; index < items.length; index += concurrency) {
    const batch = items.slice(index, index + concurrency);
    results.push(...await Promise.all(batch.map(task)));
  }

  return results;
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
