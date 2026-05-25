import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

type InmogescoSourceOptions = {
  key: string;
  baseUrl: string;
  defaultListingUrl: string;
};

const HEADERS = {
  Accept: "text/html,application/xhtml+xml",
  "Accept-Language": "es-ES,es;q=0.9",
  "User-Agent": "Mozilla/5.0 watcher-pisos/0.1",
};

export async function fetchInmogescoListings(
  config: ActiveSearchConfig,
  options: InmogescoSourceOptions,
): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === options.key);
  const listingUrl = source?.listingUrl || options.defaultListingUrl;
  const pages = await fetchAllPaginatedHtmls({
    initialUrl: listingUrl,
    fetchHtml: (url) => fetchHtml(url, options.key),
    discoverPaginationUrls,
  });
  const detailUrls = new Set<string>();

  for (const html of pages) {
    for (const url of parseDetailUrls(html, listingUrl, options.baseUrl)) {
      detailUrls.add(url);
    }
  }

  const listings = await mapWithConcurrency([...detailUrls], 2, async (url) => {
    const html = await fetchHtml(url, options.key);
    return parseInmogescoDetail(html, url, config, options);
  });

  return dedupe(listings);
}

function parseDetailUrls(html: string, listingUrl: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const urls = new Set<string>();

  $('a[href*="/inmueble/"]').each((_, element) => {
    const href = $(element).attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, listingUrl).toString();

    if (url.startsWith(baseUrl) && !url.includes("/favoritos/")) {
      urls.add(url);
    }
  });

  return [...urls];
}

function parseInmogescoDetail(
  html: string,
  url: string,
  config: Pick<ActiveSearchConfig, "zones">,
  options: InmogescoSourceOptions,
) {
  const $ = cheerio.load(html);
  const bodyText = cleanText($("body").text());
  const title =
    cleanText($("h1").first().text()) ||
    cleanText($('meta[property="og:title"]').attr("content") ?? "") ||
    cleanText($("title").text());
  const description =
    parseSection(bodyText, "Descripcion", ["Calificacion energetica", "Detalles de este"]) ||
    cleanText($('meta[name="description"]').attr("content") ?? "");
  const location = parseField(bodyText, ["Situacion"]);
  const propertyType = parseField(bodyText, ["Tipo"]) ?? inferPropertyType(title);
  const imageUrl = findImage($, options.baseUrl);
  const zone = findConfiguredZone([title, description, location, bodyText].filter(Boolean).join(" "), config);

  if (!title) {
    return null;
  }

  return {
    source: options.key,
    externalId: getExternalId(url),
    url,
    title,
    description: [title, location, description].filter(Boolean).join(" - "),
    imageUrl,
    propertyType: inferPropertyType(propertyType),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price: parsePrice(parseField(bodyText, ["Precio"]) ?? bodyText),
    area: parseFirstInteger(parseField(bodyText, ["Superficie construida", "Superficie util"]) ?? "") ?? parseArea(bodyText),
    rooms: parseFirstInteger(parseField(bodyText, ["Habitaciones"]) ?? "") ?? parseRooms(bodyText),
    status: isUnavailable(bodyText) ? "UNAVAILABLE" : undefined,
  } satisfies NormalizedListing;
}

function discoverPaginationUrls(html: string, baseUrl: string) {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const urls = new Set<string>();

  $('a[href]').each((_, element) => {
    const href = $(element).attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, base);
    const text = normalize(cleanText($(element).text()));
    const className = normalize($(element).attr("class") ?? "");
    const looksLikePage =
      className.includes("pagination") ||
      text === "siguiente" ||
      /^\d+$/.test(text) ||
      /\/page-\d+\/?$/i.test(url.pathname) ||
      /\/page\/\d+\/?$/i.test(url.pathname) ||
      /paged?=\d+/i.test(url.search);

    if (looksLikePage && url.origin === base.origin) {
      urls.add(url.toString());
    }
  });

  urls.delete(base.toString());
  return [...urls];
}

async function fetchHtml(url: string, sourceKey: string) {
  return fetchHtmlWithTimeout(url, { headers: HEADERS }).catch((error) => {
    throw new Error(`${sourceKey}: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function findImage($: cheerio.CheerioAPI, baseUrl: string) {
  const candidates = [
    $('meta[property="og:image"]').attr("content"),
    ...$("img")
      .toArray()
      .flatMap((element) => {
        const image = $(element);
        return [image.attr("data-src"), image.attr("src")];
      }),
  ];
  const image = candidates.find((value) => value && value.includes("propertyweb"));
  return image ? new URL(image, baseUrl).toString() : undefined;
}

function parseField(text: string, labels: string[]) {
  const normalizedText = normalize(text);

  for (const label of labels) {
    const normalizedLabel = normalize(label);
    const index = normalizedText.indexOf(`${normalizedLabel}:`);

    if (index === -1) {
      continue;
    }

    const rawStart = index + label.length + 1;
    const chunk = text.slice(rawStart, rawStart + 220);
    const nextLabel = chunk.search(/\s[A-Z][A-Za-z\s]{2,}:/);
    return cleanText(nextLabel > 0 ? chunk.slice(0, nextLabel) : chunk);
  }

  return undefined;
}

function parseSection(text: string, label: string, endLabels: string[]) {
  const normalizedText = normalize(text);
  const start = normalizedText.indexOf(normalize(label));

  if (start === -1) {
    return undefined;
  }

  const end = endLabels
    .map((endLabel) => normalizedText.indexOf(normalize(endLabel), start + label.length))
    .filter((index) => index > start)
    .sort((a, b) => a - b)[0];

  return cleanText(text.slice(start + label.length, end ?? start + label.length + 1200));
}

function parsePrice(text: string) {
  return parseInteger(text.match(/(\d[\d.\s]*)\s*(?:\u20ac|eur)/i)?.[1]);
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

function parseFirstInteger(value?: string) {
  return parseInteger(value?.match(/\d+/)?.[0]);
}

function isUnavailable(text: string) {
  const normalized = normalize(text);
  return normalized.includes("reservado") || normalized.includes("vendido") || normalized.includes("alquilado");
}

function getExternalId(url: string) {
  return new URL(url).pathname.replace(/^\/+|\/+$/g, "");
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
