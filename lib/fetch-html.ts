const DEFAULT_TIMEOUT_MS = 20_000;

export async function fetchHtmlWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} en ${url}`);
    }

    return response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Timeout tras ${Math.round(timeoutMs / 1000)}s en ${url}`);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
