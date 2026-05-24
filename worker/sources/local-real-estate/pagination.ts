export async function fetchAllPaginatedHtmls({
  initialUrl,
  fetchHtml,
  discoverPaginationUrls,
}: {
  initialUrl: string;
  fetchHtml: (url: string) => Promise<string>;
  discoverPaginationUrls: (html: string, baseUrl: string) => string[];
}) {
  const htmls: string[] = [];
  const visited = new Set<string>();
  const pending = [normalizeUrl(initialUrl)];

  while (pending.length > 0) {
    const url = pending.shift();

    if (!url || visited.has(url)) {
      continue;
    }

    visited.add(url);
    const html = await fetchHtml(url);
    htmls.push(html);

    for (const discoveredUrl of discoverPaginationUrls(html, url)) {
      const normalizedUrl = normalizeUrl(discoveredUrl);

      if (!visited.has(normalizedUrl) && !pending.includes(normalizedUrl)) {
        pending.push(normalizedUrl);
      }
    }
  }

  return htmls;
}

function normalizeUrl(value: string) {
  const url = new URL(value);
  url.hash = "";
  return url.toString();
}
