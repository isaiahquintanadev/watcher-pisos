import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType } from "@/lib/search-config";

const ONENA_URL = "https://www.inmobiliariaonena.com/";

export async function fetchOnenaListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "onena");
  const html = await fetchHtml(source?.listingUrl ?? ONENA_URL);
  const listings = parseOnenaListings(html, config);
  if (!listings.length && !/\/inmueble\//i.test(html)) partialCrawl("No se reconoció el listado de anuncios");
  return listings;
}

export function parseOnenaListings(html: string, config: Pick<ActiveSearchConfig, "zones">): NormalizedListing[] {
  const $ = cheerio.load(html);
  const byUrl = new Map<string, NormalizedListing>();

  $(".property").each((_, element) => {
    const card = $(element);
    const href =
      card.find('a[href*="/inmueble/"]').first().attr("href") ??
      card.find("a").first().attr("href");

    if (!href || !href.includes("/inmueble/")) {
      return;
    }

    const url = new URL(href, ONENA_URL).toString();
    const title = cleanText(card.find(".title").first().text()) || cleanText(card.find("h2,h3").first().text());
    const location = cleanText(card.find(".location").first().text());
    const priceText = cleanText(card.find(".price").first().text());
    const areaText = `${cleanText(card.find(".area").first().text())} ${title} ${url}`;
    const imageUrl = card.find("img").first().attr("data-src") ?? card.find("img").first().attr("src");
    const zone = findConfiguredZone(`${title} ${location}`, config);

    if (!title) {
      return;
    }

    const listing: NormalizedListing = {
      source: "onena",
      externalId: getOnenaExternalId(url),
      url,
      title,
      description: [title, location].filter(Boolean).join(" - "),
      imageUrl: imageUrl ? new URL(imageUrl, ONENA_URL).toString() : undefined,
      propertyType: inferPropertyType(title),
      zoneSlug: zone?.slug ?? "sin-zona",
      zoneName: zone?.name ?? "Sin zona detectada",
      price: parseInteger(priceText),
      area: parseArea(areaText),
      rooms: parseRooms(`${title} ${card.text()}`),
    };

    byUrl.set(url, listing);
  });

  return [...byUrl.values()];
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent": "watcher-pisos/0.1 (+https://isaiahhub.com)",
    },
  }).catch((error) => {
    throw new Error(`Onena: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function getOnenaExternalId(url: string) {
  return url.match(/ref-[^-]+-(\d+)\/?$/i)?.[1] ?? url.match(/-(\d+)\/?$/)?.[1] ?? url;
}

function parseArea(text: string) {
  return (
    parseInteger(text.match(/(\d+)\s*m(?:2|²)/i)?.[1]) ??
    parseInteger(text.match(/de-(\d+)-m2/i)?.[1])
  );
}

function parseRooms(text: string) {
  return parseInteger(text.match(/(\d+)\s*(?:hab|habitaciones|dormitorios)/i)?.[1]);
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
