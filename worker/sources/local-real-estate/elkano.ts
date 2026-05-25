import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";
import { findConfiguredZone, inferPropertyType, normalize } from "@/lib/search-config";
import { fetchAllPaginatedHtmls } from "./pagination";

const ELKANO_URL = "https://inmobiliariaelkano.com/";
const ELKANO_AJAX_URL = "https://inmobiliariaelkano.com/wp-admin/admin-ajax.php";
const ELKANO_LISTING_URLS = [
  "https://inmobiliariaelkano.com/inmuebles/",
];
const ELKANO_LOOP_PROVIDER = "epro-loop-builder";
const ELKANO_LOOP_QUERY_ID = "inmFilters";
const ELKANO_LOOP_WIDGET_ID = "5aa446a";
const ELKANO_LOOP_FILTERED_POST_ID = "3124";
const ELKANO_HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/xml,application/json",
  "Accept-Language": "es-ES,es;q=0.9",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 watcher-pisos/0.1",
};

export async function fetchElkanoListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "elkano");
  const detailUrls = await getElkanoDetailUrls(source?.listingUrl);
  const byExternalId = new Map<string, NormalizedListing>();

  const listings = await mapWithConcurrency(detailUrls, 2, async (url) => {
    const html = await fetchHtml(url);
    return parseElkanoListingDetail(html, url, config);
  });

  for (const listing of listings) {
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
  const location = parseField(bodyText, ["Localidad", "Municipio", "Población"]);
  const neighborhood = parseField(bodyText, ["Barrio", "Zona"]);
  const address = parseField(bodyText, ["Dirección", "Ubicación"]);
  const textForZone = [title, description, location, neighborhood, address, bodyText].filter(Boolean).join(" ");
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
    description: [title, location, neighborhood, address, description].filter(Boolean).join(" - "),
    imageUrl: imageUrl ? new URL(imageUrl, ELKANO_URL).toString() : undefined,
    propertyType: normalizePropertyType(propertyType),
    zoneSlug: zone?.slug ?? "sin-zona",
    zoneName: zone?.name ?? "Sin zona detectada",
    price: parseInteger(parseField(bodyText, ["Precio"]) ?? ""),
    area: parseInteger(parseField(bodyText, ["m2 Construidos", "m² Construidos", "Superficie construida"]) ?? "") ?? parseArea(bodyText),
    rooms: parseInteger(parseField(bodyText, ["Habitaciones"]) ?? ""),
  };
}

async function getElkanoDetailUrls(configuredUrl?: string) {
  const urls = new Set<string>();

  for (const listingUrl of ELKANO_LISTING_URLS) {
    const pages = await fetchListingIndexHtmls(listingUrl);

    for (const html of pages) {
      for (const url of parseDetailUrls(html, listingUrl)) {
        urls.add(url);
      }
    }
  }

  if (urls.size === 0 && configuredUrl) {
    const htmlOrXml = await fetchHtml(configuredUrl);

    for (const url of parseDetailUrls(htmlOrXml, configuredUrl)) {
      urls.add(url);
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

async function fetchListingIndexHtmls(url: string) {
  const initialHtml = await fetchHtml(url);
  const htmls = [initialHtml];
  const maxPages = parseJetSmartFiltersMaxPages(initialHtml);

  if (maxPages > 1) {
    for (let page = 2; page <= maxPages; page += 1) {
      htmls.push(await fetchElkanoAjaxListingPage(page, maxPages));
    }

    return htmls;
  }

  return htmls.concat(await fetchPaginatedHtmls(url));
}

async function fetchElkanoAjaxListingPage(page: number, maxPages: number) {
  const body = new URLSearchParams({
    action: "jet_smart_filters",
    provider: `${ELKANO_LOOP_PROVIDER}/${ELKANO_LOOP_QUERY_ID}`,
    "query[jet_paged]": String(page),
    "defaults[post_status]": "publish",
    "defaults[post_type]": "encargos",
    "defaults[orderby]": "post_date",
    "defaults[order]": "desc",
    "settings[widget_id]": ELKANO_LOOP_WIDGET_ID,
    "settings[filtered_post_id]": ELKANO_LOOP_FILTERED_POST_ID,
    "props[max_num_pages]": String(maxPages),
    "props[page]": "1",
    paged: String(page),
  });

  const responseText = await fetchHtmlWithTimeout(ELKANO_AJAX_URL, {
    method: "POST",
    headers: {
      ...ELKANO_HEADERS,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Referer: "https://inmobiliariaelkano.com/inmuebles/",
      "X-Requested-With": "XMLHttpRequest",
    },
    body,
  });
  const response = JSON.parse(responseText) as { content?: string };

  if (!response.content) {
    throw new Error(`Elkano: la pagina AJAX ${page} no devolvio contenido`);
  }

  return response.content;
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
    headers: ELKANO_HEADERS,
  }).catch((error) => {
    throw new Error(`Elkano: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function parseJetSmartFiltersMaxPages(html: string) {
  const match = html.match(/"max_num_pages"\s*:\s*(\d+)/);
  const parsed = match?.[1] ? Number.parseInt(match[1], 10) : 1;

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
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

function parseArea(text: string) {
  const match = text.match(/(\d{2,4})\s*m(?:2|²)\b/i);

  if (!match?.[1]) {
    return undefined;
  }

  return parseInteger(match[1]);
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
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
