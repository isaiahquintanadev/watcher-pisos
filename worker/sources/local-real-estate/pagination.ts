import { partialCrawl } from "@/lib/fetch-html";

export const MAX_PAGES = 20;

export async function fetchAllPaginatedHtmls({
  initialUrl,
  fetchHtml,
  discoverPaginationUrls,
  maxPages = MAX_PAGES,
}: {
  initialUrl: string;
  fetchHtml: (url: string) => Promise<string>;
  discoverPaginationUrls: (html: string, baseUrl: string) => string[];
  maxPages?: number;
}) {
  const htmls: string[] = [];
  const visited = new Set<string>();
  const pending = [normalizeUrl(initialUrl)];

  while (pending.length > 0 && visited.size < maxPages) {
    const url = pending.shift();

    if (!url || visited.has(url)) {
      continue;
    }

    visited.add(url);
    const html = await fetchHtml(url).catch((error: Error) => {
      partialCrawl(error.message);
      return null;
    });
    if (html === null) break;
    htmls.push(html);

    for (const discoveredUrl of discoverPaginationUrls(html, url)) {
      const normalizedUrl = normalizeUrl(discoveredUrl);

      if (!visited.has(normalizedUrl) && !pending.includes(normalizedUrl)) {
        pending.push(normalizedUrl);
      }
    }
  }

  if (pending.length) partialCrawl("El índice supera el límite de páginas de la comprobación");
  return htmls;
}

function normalizeUrl(value: string) {
  const url = new URL(value);
  url.hash = "";
  return url.toString();
}
