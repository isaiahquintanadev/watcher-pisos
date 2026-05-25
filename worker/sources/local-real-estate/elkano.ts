import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

const ELKANO_URL = "https://inmobiliariaelkano.com/";
const ELKANO_LISTING_URLS = [
  "https://inmobiliariaelkano.com/inmuebles/",
];
export async function fetchElkanoListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "elkano");
  const detailUrls = await getElkanoDetailUrls(source?.listingUrl);
  const byExternalId = new Map<string, NormalizedListing>();

  for (const url of detailUrls) {
    const html = await fetchHtml(url);
    const listing = parseElkanoListingDetail(html, url, config);

    if (listing) {
      byExternalId.set(listing.externalId, listing);
    }
  }

  return [...byExternalId.values()];
}

export function parseElkanoListingDetail(
  html: string,
  url: string,
  config: Pick<ActiveSearchConfig, "zones">,
): NormalizedListing | null {
  const $ = cheerio.load(html);
  const title = cleanText($("h1").first().text()) || cleanText($('meta[property="og:title"]').attr("content") ?? "");
  const bodyText = cleanText($("body").text());
  const description =
    cleanText($("h2:contains('Descripción')").next().text()) ||
    cleanText($('[class*="descripcion"], [class*="description"]').first().text()) ||
    cleanText($('meta[name="description"]').attr("content") ?? "");
  const propertyType = parseField(bodyText, ["Tipo de inmueble", "Tipo de propiedad"]) ?? inferPropertyType(title);
  const neighborhood = parseField(bodyText, ["Barrio"]);
  const address = parseField(bodyText, ["Dirección"]);
  const textForZone = [title, description, neighborhood, address, bodyText].filter(Boolean).join(" ");
  const zone = findConfiguredZone(textForZone, config);

  if (!title) {
    return null;
  }

  const imageUrl =
    $('meta[property="og:image"]').attr("content") ??
    $("img").first().attr("src");

  return {
    source: "elkano",
    externalId: getElkanoExternalId(url),
    url,
    title,
    description: [title, neighborhood, address, description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, ELKANO_URL).toString() : undefined,
    propertyType: normalizePropertyType(propertyType),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price: parseInteger(parseField(bodyText, ["Precio"]) ?? ""),
    area: parseInteger(parseField(bodyText, ["m2 Construidos", "m² Construidos", "Superficie construida"]) ?? ""),
    rooms: parseInteger(parseField(bodyText, ["Habitaciones"]) ?? ""),
  };
}

async function getElkanoDetailUrls(configuredUrl?: string) {
  const urls = new Set<string>();

  if (configuredUrl) {
    const htmlOrXml = await fetchHtml(configuredUrl);

    for (const url of parseDetailUrls(htmlOrXml, configuredUrl)) {
      urls.add(url);
    }
  }

  for (const listingUrl of ELKANO_LISTING_URLS) {
    const pages = await fetchPaginatedHtmls(listingUrl);

    for (const html of pages) {
      for (const url of parseDetailUrls(html, listingUrl)) {
        urls.add(url);
      }
    }
  }

  return [...urls];
}

function parseDetailUrls(htmlOrXml: string, baseUrl: string) {
  const $ = cheerio.load(htmlOrXml, { xmlMode: htmlOrXml.trimStart().startsWith("<?xml") });
  const urls = new Set<string>();

  $("loc").each((_, element) => {
    const url = cleanText($(element).text());

    if (isElkanoDetailUrl(url)) {
      urls.add(url);
    }
  });

  $('a[href*="/encargos/"], a[href*="/propiedades/"]').each((_, element) => {
    const href = $(element).attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, baseUrl).toString();

    if (isElkanoDetailUrl(url)) {
      urls.add(url);
    }
  });

  return [...urls];
}

async function fetchPaginatedHtmls(url: string) {
  return fetchAllPaginatedHtmls({
    initialUrl: url,
    fetchHtml,
    discoverPaginationUrls,
  });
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
    const looksLikePage = /^\d+$/.test(text) || /\/page\/\d+\/?$/i.test(url.pathname) || /paged?=\d+/i.test(url.search);

    if (looksLikePage && url.origin === base.origin) {
      urls.add(url.toString());
    }
  });

  urls.delete(base.toString());
  return [...urls];
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml,application/xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
    },
  }).catch((error) => {
    throw new Error(`Elkano: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function isElkanoDetailUrl(url: string) {
  return /^https:\/\/inmobiliariaelkano\.com\/(?:encargos|propiedades)\//i.test(url);
}

function getElkanoExternalId(url: string) {
  return new URL(url).pathname.replace(/^\/+|\/+$/g, "");
}

function parseField(text: string, labels: string[]) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = text.match(new RegExp(`${escaped}:\\s*([^\\n]+?)(?=\\s+[A-ZÁÉÍÓÚÑ][\\wÁÉÍÓÚÑáéíóúñ ]{2,}:|$)`, "i"));

    if (match?.[1]) {
      return cleanText(match[1]);
    }
  }

  return undefined;
}

function normalizePropertyType(value?: string) {
  if (!value) {
    return "otro";
  }

  return inferPropertyType(value);
}

function parseInteger(value: string) {
  const parsed = Number.parseInt(value.replace(/\D/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
