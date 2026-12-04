import { fetchHtmlWithTimeout, partialCrawl } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType } from "@/lib/search-config";
import { MAX_PAGES } from "./pagination";

const BASE_URL = "https://www.irizar.es/";
const SEARCH_URL = "https://www.irizar.es/es/buscador";
const COUNT_URL = "https://www.irizar.es/es/action/get_num_properties_search";
const DATA_URL = "https://www.irizar.es/es/action/get_data_property_search";
const PAGE_SIZE = 24;
const HEADERS = {
  Accept: "application/json, text/javascript, */*; q=0.01",
  "Accept-Language": "es-ES,es;q=0.9",
  Origin: "https://www.irizar.es",
  Referer: SEARCH_URL,
  "User-Agent": "Mozilla/5.0 watcher-pisos/0.1",
  "X-Requested-With": "XMLHttpRequest",
};

type IrizarSearchResponse = {
  property_search?: IrizarProperty[];
};

type IrizarCountResponse = {
  num_properties?: number;
};

type IrizarProperty = {
  propertyCode: string;
  propertyTitle?: string | null;
  propertyReference?: string | null;
  propertyDescription?: string | null;
  propertyOperation?: {
    operationType?: string | null;
    operationPriceSale?: number | null;
    operationPriceRent?: number | null;
    operationVisibilitySale?: boolean | null;
    operationVisibilityRent?: boolean | null;
  };
  propertyAddress?: {
    addressTown?: string | null;
    addressProvince?: string | null;
    addressZone?: string | null;
    addressSubZone?: string | null;
  };
  propertyFeatures?: {
    featuresType?: string | null;
    featuresSubType?: string | null;
    featuresAreaConstructed?: string | number | null;
    featuresAreaUsable?: string | number | null;
    featuresRooms?: number | null;
  };
  propertyMedia?: {
    url_large?: string | null;
  };
};

export async function fetchIrizarListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const count = await fetchCount();
  const listings: NormalizedListing[] = [];

  if (count > PAGE_SIZE * MAX_PAGES) partialCrawl("El índice supera el límite de páginas de la comprobación");
  for (let offset = 0; offset < Math.min(count, PAGE_SIZE * MAX_PAGES); offset += PAGE_SIZE) {
    const response = await fetchSearchPage(offset).catch((error: Error) => {
      partialCrawl(error.message);
      return null;
    });
    if (!response?.property_search?.length) {
      partialCrawl("El índice devolvió una página incompleta");
      break;
    }

    for (const property of response.property_search ?? []) {
      const listing = normalizeProperty(property, config);

      if (listing) {
        listings.push(listing);
      }
    }
  }

  return dedupe(listings);
}

async function fetchCount() {
  const response = await postForm<IrizarCountResponse>(COUNT_URL, {
    search_group: "false",
    web_group: "true",
    check_filter_groups: "1",
  });

  if (typeof response.num_properties !== "number" || response.num_properties < 0) {
    throw new Error("Irizar no devolvió el número de inmuebles");
  }
  return response.num_properties;
}

async function fetchSearchPage(offset: number) {
  return postForm<IrizarSearchResponse>(DATA_URL, {
    limit: `${offset},${PAGE_SIZE}`,
    search_group: "false",
    web_group: "true",
    check_filter_groups: "1",
  });
}

async function postForm<T>(url: string, data: Record<string, string>) {
  const text = await fetchHtmlWithTimeout(url, {
    method: "POST",
    headers: {
      ...HEADERS,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    },
    body: new URLSearchParams(data),
  }).catch((error) => {
    throw new Error(`Irizar: ${error instanceof Error ? error.message : String(error)}`);
  });

  return JSON.parse(text) as T;
}

function normalizeProperty(
  property: IrizarProperty,
  config: Pick<ActiveSearchConfig, "zones">,
): NormalizedListing | null {
  if (!property.propertyCode) {
    return null;
  }

  const address = [
    property.propertyAddress?.addressSubZone,
    property.propertyAddress?.addressZone,
    property.propertyAddress?.addressTown,
    property.propertyAddress?.addressProvince,
  ].filter(Boolean).join(", ");
  const title =
    cleanText(property.propertyTitle ?? "") ||
    [property.propertyFeatures?.featuresType, "en venta", address].filter(Boolean).join(" ");
  const description = cleanText(stripHtml(property.propertyDescription ?? ""));
  const zone = findConfiguredZone(address, config);

  if (!zone) {
    return null;
  }

  const url = new URL(`propiedad/${property.propertyCode}`, BASE_URL).toString();
  const price = property.propertyOperation?.operationVisibilitySale === false
    ? undefined
    : toInteger(property.propertyOperation?.operationPriceSale);

  return {
    source: "irizar",
    externalId: property.propertyCode,
    url,
    title,
    description: [title, address, description].filter(Boolean).join(" - "),
    imageUrl: property.propertyMedia?.url_large ? new URL(property.propertyMedia.url_large, BASE_URL).toString() : undefined,
    propertyType: inferPropertyType(`${property.propertyFeatures?.featuresType ?? ""} ${property.propertyFeatures?.featuresSubType ?? ""} ${title}`),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price,
    area: toInteger(property.propertyFeatures?.featuresAreaConstructed) ?? toInteger(property.propertyFeatures?.featuresAreaUsable),
    rooms: toInteger(property.propertyFeatures?.featuresRooms),
    hasElevator: inferIrizarBooleanFeature(description, ["ascensor", "elevador"], ["sin ascensor", "no tiene ascensor", "no dispone de ascensor"]),
  };
}

function inferIrizarBooleanFeature(text: string, positiveKeywords: string[], negativeKeywords: string[]) {
  const normalized = normalizeText(text);

  if (negativeKeywords.some((keyword) => normalized.includes(normalizeText(keyword)))) {
    return false;
  }

  if (positiveKeywords.some((keyword) => normalized.includes(normalizeText(keyword)))) {
    return true;
  }

  return undefined;
}

function toInteger(value?: string | number | null) {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }

  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value).replace(",", "."));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }

  return Math.round(parsed);
}

function dedupe(listings: NormalizedListing[]) {
  const byId = new Map<string, NormalizedListing>();

  for (const listing of listings) {
    byId.set(listing.externalId, listing);
  }

  return [...byId.values()];
}

function stripHtml(value: string) {
  return value.replace(/<[^>]+>/g, " ");
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}
