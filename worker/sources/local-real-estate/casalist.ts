import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";
import { readDetails } from "./details";

const CASALIST_URL = "https://casalist.es/";
const DEFAULT_CASALIST_LISTING_URL = "https://casalist.es/inmuebles/";

export async function fetchCasalistListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "casalist");
  const listingUrl = source?.listingUrl || DEFAULT_CASALIST_LISTING_URL;
  const htmlPages = await fetchPaginatedHtmls(listingUrl);
  const byExternalId = new Map<string, NormalizedListing>();

  for (const html of htmlPages) {
    for (const listing of parseCasalistListingCards(html, config)) {
      byExternalId.set(listing.externalId, listing);
    }
  }

  if (!byExternalId.size && htmlPages.length === 0) partialCrawl("No se pudo comprobar el inventario");
  const byUrl = new Map([...byExternalId.values()].map((listing) => [listing.url, listing]));
  const enriched = await readDetails("casalist", [...byUrl.keys()], async (url) =>
    parseCasalistListingDetail(await fetchHtml(url), byUrl.get(url)!, config));
  for (const listing of enriched) {
    if (!listing.cached) byExternalId.set(listing.externalId, listing);
  }
  return [...byExternalId.values()];
}

export function parseCasalistListingCards(
  html: string,
  config: Pick<ActiveSearchConfig, "zones">,
): NormalizedListing[] {
  const $ = cheerio.load(html);
  const listings = new Map<string, NormalizedListing>();

  $('a[href*="/compra-venta-de-pisos/"], a[href*="/inmueble/"], a[href*="/propiedad/"]').each((_, element) => {
    const href = $(element).attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, CASALIST_URL).toString();
    const card = $(element).closest("article, .item-wrap, .property-item, .listing-item, .grid-view, .item-listing");
    const container = card.length ? card : $(element).parent();
    const title = cleanText($(element).text()) || cleanText(container.find("h2,h3").first().text());
    const text = cleanText(container.text());
    const zone = findConfiguredZone(`${title} ${text}`, config);

    if (!title) {
      return;
    }

    const imageUrl = findCasalistImage($, container);
    const unavailableStatus = findCasalistUnavailableStatus($, container);

    listings.set(getCasalistExternalId(url), {
      source: "casalist",
      externalId: getCasalistExternalId(url),
      url,
      title,
      description: [title, text].filter(Boolean).join(" - "),
      imageUrl: imageUrl ? new URL(imageUrl, CASALIST_URL).toString() : undefined,
      propertyType: inferCasalistPropertyType(title, text),
      zoneSlug: zone?.slug ?? "sin-zona",
      zoneName: zone?.name ?? "Sin zona detectada",
      price: parsePrice(text),
      area: parseArea(text),
      rooms: parseRooms(text),
      status: unavailableStatus ? "UNAVAILABLE" : undefined,
    });
  });

  return [...listings.values()];
}

export function parseCasalistListingDetail(
  html: string,
  baseListing: NormalizedListing,
  config: Pick<ActiveSearchConfig, "zones">,
): NormalizedListing {
  const $ = cheerio.load(html);
  const title =
    cleanText($("h1").first().text()) ||
    cleanText($('meta[property="og:title"]').attr("content") ?? "") ||
    baseListing.title;
  const description =
    cleanText($('[class*="description"], [class*="descripcion"]').first().text()) ||
    cleanText($('meta[name="description"]').attr("content") ?? "") ||
    baseListing.description;
  const bodyText = cleanText($("body").text());
  const textForZone = `${title} ${description ?? ""}`;
  const zone = findConfiguredZone(textForZone, config);
  const imageUrl = findCasalistImage($, $("body"));
  const unavailableStatus = findCasalistUnavailableStatus($, $("body"));

  return {
    ...baseListing,
    title,
    description: [title, description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, CASALIST_URL).toString() : baseListing.imageUrl,
    propertyType: inferCasalistPropertyType(title, description ?? baseListing.description ?? ""),
    zoneSlug: zone?.slug ?? baseListing.zoneSlug,
    zoneName: zone?.name ?? baseListing.zoneName,
    price: parsePrice(bodyText) ?? baseListing.price,
    area: parseArea(bodyText) ?? baseListing.area,
    rooms: parseRooms(bodyText) ?? baseListing.rooms,
    status: unavailableStatus ? "UNAVAILABLE" : baseListing.status,
  };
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
    const rel = normalize($(element).attr("rel") ?? "");
    const className = normalize($(element).attr("class") ?? "");
    const looksLikePage =
      rel.includes("next") ||
      className.includes("page-numbers") ||
      text === "siguiente" ||
      /^\d+$/.test(text) ||
      /\/page\/\d+\/?$/i.test(url.pathname) ||
      /paged?=\d+/i.test(url.search);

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
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
    },
  }).catch((error) => {
    throw new Error(`Casalist: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function getCasalistExternalId(url: string) {
  return new URL(url).pathname.replace(/^\/+|\/+$/g, "");
}

function inferCasalistPropertyType(title: string, context = "") {
  const titleType = inferResidentialType(removeBrand(title));

  if (titleType) {
    return titleType;
  }

  const contextType = inferResidentialType(removeBrand(context));

  if (contextType) {
    return contextType;
  }

  return inferPropertyType(removeBrand(`${title} ${context}`));
}

function removeBrand(value: string) {
  return value.replace(/casalist/gi, "");
}

function inferResidentialType(value: string) {
  const normalized = normalize(value);

  if (normalized.includes("duplex")) return "duplex";
  if (normalized.includes("atico")) return "atico";
  if (normalized.includes("chalet")) return "chalet";
  if (normalized.includes("casa")) return "casa";
  if (normalized.includes("apartamento")) return "apartamento";
  if (
    normalized.includes("piso") ||
    normalized.includes("vivienda") ||
    normalized.includes("inmueble")
  ) {
    return "piso";
  }

  return undefined;
}

function findCasalistImage($: cheerio.CheerioAPI, container: ReturnType<cheerio.CheerioAPI>) {
  const candidates = [
    $('meta[property="og:image"]').attr("content"),
    ...container
      .find("img")
      .toArray()
      .flatMap((element) => {
        const image = $(element);

        return [
          image.attr("data-src"),
          image.attr("data-lazy-src"),
          image.attr("src"),
          image.attr("srcset")?.split(",").at(-1)?.trim().split(/\s+/)[0],
        ];
      }),
  ];

  const imageUrl = candidates.find((candidate) => candidate && isLikelyPropertyImage(candidate));
  return imageUrl ? new URL(imageUrl, CASALIST_URL).toString() : undefined;
}

function isLikelyPropertyImage(value: string) {
  const normalized = value.toLowerCase();

  return (
    normalized.includes("/wp-content/uploads/") &&
    !normalized.includes("logo") &&
    !normalized.includes("placeholder") &&
    !normalized.endsWith(".svg")
  );
}

function findCasalistUnavailableStatus(
  $: cheerio.CheerioAPI,
  container: ReturnType<cheerio.CheerioAPI>,
) {
  const statusText = normalize(
    [
      ...container
        .find(
          [
            ".label-status",
            "[class*='status-color']",
            "a[href*='/tipo-de-operacion/vendida']",
            "a[href*='/tipo-de-operacion/reservada']",
            "a[href*='/tipo-de-operacion/alquilada']",
          ].join(","),
        )
        .toArray()
        .map((element) => $(element).text()),
      ...container
        .find("a[href*='/tipo-de-operacion/']")
        .toArray()
        .map((element) => $(element).attr("href") ?? ""),
    ].join(" "),
  );

  return (
    statusText.includes("vendida") ||
    statusText.includes("reservada") ||
    statusText.includes("alquilada")
  );
}

function parsePrice(text: string) {
  return parseInteger(text.match(/(\d[\d.\s]*)\s*€/)?.[1]);
}

function parseArea(text: string) {
  return parseInteger(text.match(/(\d+)\s*m(?:2|²)/i)?.[1]);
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

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}
