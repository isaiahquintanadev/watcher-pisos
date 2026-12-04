import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import { findConfiguredZone, inferPropertyType, type ActiveSearchConfig } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

const searchUrl = "https://www.irizar.es/es/buscador";
const headers = { Accept: "text/html", "Accept-Language": "es-ES,es;q=0.9" };
const localCities = [
  { province: "48", location: "7524", zoneSlugs: ["astrabudua", "erandio"] },
  { province: "48", location: "7553", zoneSlugs: ["leioa"] },
];
type Zones = Pick<ActiveSearchConfig, "zones">;

export async function fetchIrizarListings(config: ActiveSearchConfig) {
  const index = new URL(config.sources.find((source) => source.key === "irizar")?.listingUrl ?? searchUrl);
  const zones = config.zones.map((zone) => zone.slug);
  const cities = localCities.filter((city) => city.zoneSlugs.some((slug) => zones.includes(slug)))
    .map(({ province, location }) => ({ province, location }));
  const additional = config.zones.filter((zone) => !localCities.some((city) => city.zoneSlugs.includes(zone.slug)));
  if (additional.length) cities.push(...await fetchCities(index, { zones: additional }));
  return scanCities(index, cities, config);
}

async function fetchCities(index: URL, config: Zones) {
  const cityForm = cheerio.load(await fetchPage(index.href));
  return cityForm("#sf_location option[data-province]").toArray().flatMap((element) => {
    const option = cityForm(element);
    const town = option.text().trim();
    const location = option.attr("value");
    const province = option.attr("data-province");
    if (!location || !province || !/^\d+$/.test(location) || !/^\d+$/.test(province)) return [];
    return findConfiguredZone(town, config) ? [{ province, location }] : [];
  });
}

async function scanCities(index: URL, cities: { province: string; location: string }[], config: Zones) {
  const result = new Map<string, NormalizedListing>();
  if (!cities.length) partialCrawl("El buscador público de Irizar no muestra municipios configurados");

  // Se consultan los mismos filtros públicos que utiliza el formulario.
  for (const city of cities) {
    const town = new URL(index);
    town.search = new URLSearchParams(city).toString();
    const pages = await fetchAllPaginatedHtmls({
      initialUrl: town.href, fetchHtml: fetchPage,
      discoverPaginationUrls(html) {
        const $ = cheerio.load(html);
        return $(".inmotek-pagination-bar a[href]").toArray().flatMap((element) => {
          const next = new URL($(element).attr("href")!, town);
          const page = next.searchParams.get("page") ?? "";
          if (next.origin !== town.origin || next.pathname !== town.pathname ||
            next.searchParams.get("location") !== city.location || !/^\d+$/.test(page) || +page < 2) return [];
          return [next.href];
        });
      },
    });
    for (const page of pages) {
      const inventory = parseIrizarCards(page, town, config);
      if (!inventory.recognized || inventory.errors) {
        partialCrawl("Irizar devolvió una página con fichas incompletas", inventory.errors);
      }
      for (const listing of inventory.listings) result.set(listing.externalId, listing);
    }
  }
  return [...result.values()];
}

export function parseIrizarCards(html: string, page: URL, config: Zones) {
  const $ = cheerio.load(html);
  const catalog = $("#list_properties_search_type_4");
  const cards = catalog.find(".card-data[data-name]");
  let recognized = cards.length === 0 && catalog.length > 0;
  let errors = 0;
  const listings: NormalizedListing[] = [];
  cards.each((_, element) => {
    const card = $(element);
    const id = card.attr("data-name") ?? "";
    const title = card.find(".title-text-card-search").first().text().trim();
    const address = card.find(".address-text-card-search").first().text().trim();
    const description = card.find(".desc-text-card-search-list").first().text().trim();
    const href = card.find('a[href*="/propiedad/"]').first().attr("href");
    if (!id || !title || !address || !href) {
      errors += 1;
      return;
    }
    const url = new URL(href, page);
    if (url.origin !== page.origin || !url.pathname.endsWith("/" + id)) {
      errors += 1;
      return;
    }
    recognized = true;
    const zone = findConfiguredZone(address, config) ?? findConfiguredZone(title, config);
    const price = card.find(".price-text-card-search").first().text().match(/([\d.,\s]+)\s*€/u)?.[1];
    const attributes = card.find('[class*="features1-text-card"], [class*="features2-text-card"]');
    const bedrooms = attributes.find('[title="Habitaciones"]').first().get(0)?.prev;
    const rooms = bedrooms?.type === "text" ? bedrooms.data.match(/\d+/)?.[0] : undefined;
    const area = (attributes.text() + " " + description).match(/(\d+)\s*m(?:2|²)(?!\d)/u)?.[1];
    const image = card.find(".carousel-item.active img, img").first().attr("src");
    const type = inferPropertyType(title);
    listings.push({
      source: "irizar", externalId: id, title, url: url.href,
      description: [title, address, description].filter(Boolean).join(" - "),
      preserveDescription: true,
      imageUrl: image ? new URL(image, url).href : undefined, propertyType: type === "otro" ? undefined : type,
      zoneSlug: zone?.slug ?? "sin-zona", zoneName: zone?.name ?? "Sin zona detectada",
      price: price ? Number(price.replace(/\D/g, "")) : undefined,
      area: area ? Number(area) : undefined, rooms: rooms ? Number(rooms) : undefined,
      hasElevator: attributes.find('[title="Ascensor"]').length > 0 || undefined,
      hasGarage: attributes.find('[title="Garaje"]').length > 0 || undefined,
      hasStorageRoom: attributes.find('[title="Trastero"]').length > 0 || undefined,
      hasTerrace: attributes.find('[title="Terraza"]').length > 0 || undefined,
    });
  });
  return { listings, recognized, errors };
}

function fetchPage(url: string) {
  return fetchHtmlWithTimeout(url, { headers });
}
