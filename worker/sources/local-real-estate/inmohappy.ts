import * as cheerio from "cheerio";
import { fetchHtmlWithTimeout } from "@/lib/fetch-html";
import type { NormalizedListing } from "@/lib/listings";
import type { ActiveSearchConfig } from "@/lib/search-config";

const BASE_URL = "https://inmohappy.com/";
const DEFAULT_LISTING_URL = "https://inmohappy.com/leioa";
const HEADERS = {
  Accept: "text/html,application/xhtml+xml,application/xml",
  "Accept-Language": "es-ES,es;q=0.9",
  "User-Agent": "Mozilla/5.0 watcher-pisos/0.1",
};

export async function fetchInmoHappyListings(config: ActiveSearchConfig): Promise<NormalizedListing[]> {
  const source = config.sources.find((item) => item.key === "inmohappy");
  const listingUrl = source?.listingUrl || DEFAULT_LISTING_URL;
  const html = await fetchHtml(listingUrl);
  const sitemap = await fetchHtml("https://inmohappy.com/sitemap.xml").catch(() => "");
  const urls = new Set([
    ...parsePotentialListingUrls(html, listingUrl),
    ...parsePotentialListingUrls(sitemap, BASE_URL),
  ]);

  if (urls.size === 0) {
    console.log("InmoHappy: no se han encontrado fichas publicas de inmuebles en la pagina de Leioa ni en sitemap.");
  }

  return [];
}

function parsePotentialListingUrls(htmlOrXml: string, baseUrl: string) {
  const $ = cheerio.load(htmlOrXml, { xmlMode: htmlOrXml.trimStart().startsWith("<?xml") });
  const urls = new Set<string>();

  $("loc, a[href]").each((_, element) => {
    const href = element.tagName === "loc" ? $(element).text() : $(element).attr("href");

    if (!href) {
      return;
    }

    const url = new URL(href, baseUrl).toString();

    if (/\/(?:inmueble|propiedad|listing)\//i.test(url)) {
      urls.add(url);
    }
  });

  return [...urls];
}

async function fetchHtml(url: string) {
  return fetchHtmlWithTimeout(url, { headers: HEADERS }).catch((error) => {
    throw new Error(`InmoHappy: ${error instanceof Error ? error.message : String(error)}`);
  });
}
