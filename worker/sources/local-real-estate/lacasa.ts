import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

const LACASA_URL = "https://www.lacasa.net/";
const ZONE_TO_LACASA_TOWNS: Record<string, string[]> = {
  astrabudua: ["erandio"],
  erandio: ["erandio"],
  leioa: ["leioa"],
};

export async function fetchLacasaListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "lacasa");
  const urls = getLacasaListingUrls(config, source?.listingUrl);
  const byExternalId = new Map<string, NormalizedListing>();

  for (const url of urls) {
    const htmlPages = await fetchPaginatedHtmls(url);

    for (const html of htmlPages) {
      const listings = parseLacasaListings(html, config);

      for (const listing of listings) {
        byExternalId.set(listing.externalId, listing);
      }
    }
  }

  return [...byExternalId.values()];
}

export async function enrichLacasaListing(
  listing: NormalizedListing,
  config: Pick<ActiveSearchConfig, "zones">,
): Promise<NormalizedListing> {
  const html = await fetchHtml(listing.url);
  return parseLacasaListingDetail(html, listing, config);
}

export function parseLacasaListings(html: string, config: Pick<ActiveSearchConfig, "zones">): NormalizedListing[] {
  const $ = cheerio.load(html);
  const byUrl = new Map<string, NormalizedListing>();

  $(".realestate-ad-tile").each((_, element) => {
    const card = $(element);
    const href = card.find('a[href*="/inmueble/"]').first().attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, LACASA_URL).toString();
    const title = cleanText(card.find(".realestate-ad-title").first().text()) || cleanText(card.find("h3").first().text());
    const location = cleanText(card.find(".realestate-ad-location").first().text());
    const statsText = cleanText(card.find(".realestate-ad-stats").first().text());
    const priceText = cleanText(card.find(".realestate-ad-price").first().text());
    const imageUrl = card.find("img[data-lazy]").first().attr("data-lazy") ?? card.find("img").first().attr("src");
    const zone = findConfiguredZone(`${title} ${location}`, config);

    if (!title) {
      return;
    }

    const listing: NormalizedListing = {
      source: "lacasa",
      externalId: getLacasaExternalId(url),
      url,
      title,
      description: [title, location, statsText].filter(Boolean).join(" - "),
      imageUrl: imageUrl ? new URL(imageUrl, LACASA_URL).toString() : undefined,
      propertyType: inferPropertyType(title),
      zoneSlug: zone?.slug ?? "sin-zona",
      zoneName: zone?.name ?? "Sin zona detectada",
      price: parseInteger(priceText),
      area: parseArea(statsText),
      rooms: parseRooms(statsText),
    };

    byUrl.set(url, listing);
  });

  return [...byUrl.values()];
}

export function parseLacasaListingDetail(
  html: string,
  listing: NormalizedListing,
  config: Pick<ActiveSearchConfig, "zones">,
): NormalizedListing {
  const $ = cheerio.load(html);
  const title =
    cleanText($("h1").first().text()) ||
    cleanText($('meta[property="og:title"]').attr("content") ?? "") ||
    listing.title;
  const metaDescription = cleanText($('meta[name="description"]').attr("content") ?? "");
  const detailDescription = cleanText(
    [
      $('[itemprop="description"]').first().text(),
      $(".realestate-ad-description").first().text(),
      $(".description").first().text(),
      $(".ad-description").first().text(),
    ]
      .filter(Boolean)
      .join(" "),
  );
  const detailText = cleanText($("body").text());
  const imageUrl =
    $('meta[property="og:image"]').attr("content") ??
    $("img[data-lazy]").first().attr("data-lazy") ??
    $("img").first().attr("src");
  const textForZone = `${title} ${metaDescription} ${detailDescription} ${detailText}`;
  const zone = findConfiguredZone(textForZone, config);
  const detailsForNumbers = `${listing.description ?? ""} ${metaDescription} ${detailDescription} ${detailText}`;

  return {
    ...listing,
    title,
    description: [title, metaDescription, detailDescription || listing.description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, LACASA_URL).toString() : listing.imageUrl,
    propertyType: inferPropertyType(title),
    zoneSlug: zone?.slug ?? listing.zoneSlug,
    zoneName: zone?.name ?? listing.zoneName,
    area: parseArea(detailsForNumbers) ?? listing.area,
    rooms: parseRooms(detailsForNumbers) ?? listing.rooms,
  };
}

async function fetchPaginatedHtmls(url: string) {
  return fetchAllPaginatedHtmls({
    initialUrl: url,
    fetchHtml,
    discoverPaginationUrls,
  });
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
    },
  }).catch((error) => {
    throw new Error(`La Casa: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function getLacasaExternalId(url: string) {
  return url.match(/\/inmueble\/([^/?#]+)/i)?.[1] ?? url;
}

function getLacasaListingUrls(config: Pick<ActiveSearchConfig, "zones">, configuredUrl?: string) {
  const urls = [configuredUrl ?? LACASA_URL, ...getZoneSearchUrls(config)]
    .map((url) => url.trim())
    .filter(Boolean);

  return [...new Set(urls)];
}

function getZoneSearchUrls(config: Pick<ActiveSearchConfig, "zones">) {
  const towns = config.zones.flatMap((zone) => {
    const normalizedSlug = normalize(zone.slug);
    const normalizedName = normalize(zone.name);

    return ZONE_TO_LACASA_TOWNS[normalizedSlug] ?? [normalizedSlug, normalizedName];
  });
  const uniqueTowns = [...new Set(towns)];

  return uniqueTowns.flatMap((town) => [
    new URL(`/venta/residencial/vizcaya/${town}`, LACASA_URL).toString(),
    new URL(`/alquiler/residencial/vizcaya/${town}`, LACASA_URL).toString(),
  ]);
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
    const looksLikePagination =
      rel.includes("next") ||
      text === "siguiente" ||
      /^\d+$/.test(text) ||
      /(?:pagina|page|p)=\d+/i.test(url.search) ||
      /\/(?:pagina|page)\/\d+\/?$/i.test(url.pathname);

    if (
      looksLikePagination &&
      url.origin === base.origin &&
      url.pathname.startsWith(base.pathname.replace(/\/$/, ""))
    ) {
      urls.add(url.toString());
    }
  });

  urls.delete(base.toString());
  return [...urls];
}

function parseArea(text: string) {
  return parseInteger(text.match(/(\d+)\s*m(?:2|²)/i)?.[1]);
}

function parseRooms(text: string) {
  return parseInteger(text.match(/(\d+)\s*(?:dorm|hab|habitaciones|dormitorios)/i)?.[1]);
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
