import * as cheerio from "cheerio";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType } from "@/lib/search-config";

const LACASA_URL = "https://www.lacasa.net/";

export async function fetchLacasaListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "lacasa");
  const html = await fetchHtml(source?.listingUrl ?? LACASA_URL);
  return parseLacasaListings(html, config);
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

    if (!title || !zone) {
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
      zoneSlug: zone.slug,
      zoneName: zone.name,
      price: parseInteger(priceText),
      area: parseArea(statsText),
      rooms: parseRooms(statsText),
    };

    byUrl.set(url, listing);
  });

  return [...byUrl.values()];
}

async function fetchHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
    },
  });

  if (!response.ok) {
    throw new Error(`La Casa respondio ${response.status} en ${url}`);
  }

  return response.text();
}

function getLacasaExternalId(url: string) {
  return url.match(/\/inmueble\/([^/?#]+)/i)?.[1] ?? url;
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
