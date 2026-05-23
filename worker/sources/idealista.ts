import type { NormalizedListing } from "@/lib/listings";
import { readFile } from "node:fs/promises";

const DEFAULT_ASTRABUDUA_URL =
  "https://www.idealista.com/venta-viviendas/astrabudua-vizcaya/";

export function getIdealistaSearchUrls() {
  const raw = process.env.IDEALISTA_SEARCH_URLS?.trim();

  if (!raw) {
    return [DEFAULT_ASTRABUDUA_URL];
  }

  return raw
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
}

export async function fetchIdealistaListings() {
  const htmlFiles = getIdealistaHtmlFiles();
  if (htmlFiles.length > 0) {
    return fetchIdealistaListingsFromFiles(htmlFiles);
  }

  const urls = getIdealistaSearchUrls();
  const listings: NormalizedListing[] = [];

  for (const url of urls) {
    const html = await fetchIdealistaHtml(url);
    listings.push(...parseIdealistaSearchPage(html));
  }

  return dedupeListings(listings);
}

function getIdealistaHtmlFiles() {
  const raw = process.env.IDEALISTA_HTML_FILES?.trim();

  if (!raw) {
    return [];
  }

  return raw
    .split(",")
    .map((path) => path.trim())
    .filter(Boolean);
}

async function fetchIdealistaListingsFromFiles(paths: string[]) {
  const listings: NormalizedListing[] = [];

  for (const path of paths) {
    const html = await readFile(path, "utf-8");
    listings.push(...parseIdealistaSearchPage(html));
  }

  return dedupeListings(listings);
}

async function fetchIdealistaHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "es-ES,es;q=0.9",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36",
    },
  });

  if (!response.ok) {
    throw new Error(`Idealista respondio ${response.status} en ${url}`);
  }

  return response.text();
}

export function parseIdealistaSearchPage(html: string): NormalizedListing[] {
  const articles = html.match(/<article\b[\s\S]*?<\/article>/gi) ?? [];
  const parsed = articles
    .map((article) => parseIdealistaArticle(article))
    .filter((listing): listing is NormalizedListing => Boolean(listing));

  if (parsed.length > 0) {
    return parsed;
  }

  return parseIdealistaLinksFallback(html);
}

function parseIdealistaArticle(article: string): NormalizedListing | null {
  const href =
    matchFirst(article, /<a\b[^>]*class="[^"]*\bitem-link\b[^"]*"[^>]*href="([^"]+)"/i) ??
    matchFirst(article, /href="([^"]*\/inmueble\/[^"]+)"/i);
  const title =
    matchFirst(article, /<a\b[^>]*class="[^"]*\bitem-link\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ??
    matchFirst(article, /title="([^"]+)"/i);
  const externalId =
    matchFirst(article, /data-element-id="([^"]+)"/i) ??
    matchFirst(href ?? "", /\/inmueble\/(\d+)/i);

  if (!href || !title || !externalId) {
    return null;
  }

  const text = cleanText(article);

  return {
    source: "idealista",
    externalId,
    url: absolutizeIdealistaUrl(href),
    title: cleanText(title),
    description: text.slice(0, 500),
    zoneSlug: "astrabudua",
    zoneName: "Astrabudua",
    price: parsePrice(text),
    area: parseArea(text),
    rooms: parseRooms(text),
    skipScoring: true,
  };
}

function parseIdealistaLinksFallback(html: string): NormalizedListing[] {
  const listings: NormalizedListing[] = [];
  const linkRegex = /<a\b[^>]*href="([^"]*\/inmueble\/(\d+)\/?[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;

  while ((match = linkRegex.exec(html))) {
    const [, href, externalId, rawTitle] = match;
    const title = cleanText(rawTitle);

    if (!title || title.length < 8) {
      continue;
    }

    const start = Math.max(0, match.index - 2000);
    const end = Math.min(html.length, match.index + 3000);
    const nearbyText = cleanText(html.slice(start, end));

    listings.push({
      source: "idealista",
      externalId,
      url: absolutizeIdealistaUrl(href),
      title,
      description: nearbyText.slice(0, 500),
      zoneSlug: "astrabudua",
      zoneName: "Astrabudua",
      price: parsePrice(nearbyText),
      area: parseArea(nearbyText),
      rooms: parseRooms(nearbyText),
      skipScoring: true,
    });
  }

  return dedupeListings(listings);
}

function dedupeListings(listings: NormalizedListing[]) {
  const byId = new Map<string, NormalizedListing>();

  for (const listing of listings) {
    byId.set(`${listing.source}:${listing.externalId}`, listing);
  }

  return [...byId.values()];
}

function parsePrice(text: string) {
  return parseInteger(matchFirst(text, /([\d.]+)\s*€/i));
}

function parseArea(text: string) {
  return parseInteger(matchFirst(text, /(\d+)\s*m[²2]/i));
}

function parseRooms(text: string) {
  return parseInteger(matchFirst(text, /(\d+)\s*hab/i));
}

function parseInteger(value?: string | null) {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value.replace(/\D/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function matchFirst(text: string, pattern: RegExp) {
  return text.match(pattern)?.[1];
}

function cleanText(value: string) {
  return value
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function absolutizeIdealistaUrl(href: string) {
  return new URL(href, "https://www.idealista.com").toString();
}
