import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";

const BASE_URL = "https://pisoscompraventaleioa.com/";
const DEFAULT_LISTING_URL = "https://pisoscompraventaleioa.com/inmuebles/";
const HEADERS = {
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "es-ES,es;q=0.9",
  "User-Agent": "Mozilla/5.0 watcher-pisos/0.1",
};

export async function fetchPisosLeioaListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "pisosleioa");
  const listingUrl = source?.listingUrl || DEFAULT_LISTING_URL;
  const html = await fetchHtml(listingUrl);
  const detailUrls = parseDetailUrls(html, listingUrl);
  const listings = await mapWithConcurrency(detailUrls, 2, async (url) => parseDetail(await fetchHtml(url), url, config));

  return dedupe(listings);
}

function parseDetailUrls(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const urls = new Set<string>();

  $('a[href*="/listing/"]').each((_, element) => {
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
    cleanText($(".listing-description, .wpsight-listing-description, .entry-content").first().text()) ||
    cleanText($('meta[name="description"]').attr("content") ?? "");
  const imageUrl =
    $('meta[property="og:image"]').attr("content") ??
    $("img[src*='/wp-content/uploads/']").first().attr("src");
  const zone = findConfiguredZone([title, description, bodyText].filter(Boolean).join(" "), config);

  if (!title) {
    return null;
  }

  return {
    source: "pisosleioa",
    externalId: new URL(url).pathname.replace(/^\/+|\/+$/g, ""),
    url,
    title,
    description: [title, description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, BASE_URL).toString() : undefined,
    propertyType: inferPropertyType(`${title} ${bodyText}`),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price: parsePrice(bodyText),
    area: parseFirstInteger(findAfter(bodyText, ["Superficie habitable", "Superficie"]) ?? "") ?? parseArea(bodyText),
    rooms: parseFirstInteger(findAfter(bodyText, ["Habitaciones"]) ?? "") ?? parseRooms(bodyText),
  } satisfies NormalizedListing;
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, { headers: HEADERS }).catch((error) => {
    throw new Error(`pisosleioa: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function findAfter(text: string, labels: string[]) {
  const normalizedText = normalize(text);

  for (const label of labels) {
    const index = normalizedText.indexOf(normalize(label));

    if (index === -1) {
      continue;
    }

    return cleanText(text.slice(index + label.length, index + label.length + 80));
  }

  return undefined;
}

function parsePrice(text: string) {
  return parseInteger(text.match(/(\d[\d.\s]*)\s*(?:\u20ac|eur)/i)?.[1]);
}

function parseArea(text: string) {
  return parseInteger(text.match(/(\d+)\s*m(?:2|\u00b2|&sup2;)/i)?.[1]);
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

function parseFirstInteger(value?: string) {
  return parseInteger(value?.match(/\d+/)?.[0]);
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
