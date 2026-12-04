import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import robotsParser from "robots-parser";

const agent = "WatcherPisos";
const robotsCache = new Map<string, { until: number; rules: ReturnType<typeof robotsParser> }>();
type Crawl = ReturnType<typeof newCrawl>;
const context = new AsyncLocalStorage<Crawl>();

export function newCrawl(base: string, delaySeconds: number, maxMinutes = 7) {
  return {
    hostname: new URL(base).hostname.replace(/^www\./, ""),
    delay: Math.max(2, delaySeconds) * 1000,
    deadline: Date.now() + maxMinutes * 60_000,
    remaining: 32, requests: 0, successes: 0, recognizedDetails: 0, extractionErrors: 0, verifiedEmpty: false, nextRequest: 0, retryAt: 0,
    issue: "", stopped: false, exhausted: false, tail: Promise.resolve(),
    cache: new Map<string, string>(),
    checkpoints: new Map<string, boolean>(),
  };
}

export const inCrawl = <T>(crawl: Crawl, work: () => T) => context.run(crawl, work);
export const currentCrawl = () => context.getStore();

export function partialCrawl(reason: string, errors = 0) {
  const crawl = currentCrawl();
  if (!crawl) return;
  crawl.issue ||= reason;
  crawl.extractionErrors += errors;
}

export function retryAfter(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? now + Math.max(0, seconds) * 1000 : Date.parse(value) || 0;
}

function stop(crawl: Crawl, message: string, retryAt = 0): never {
  crawl.issue = message;
  crawl.stopped = true;
  crawl.retryAt = Math.max(crawl.retryAt, retryAt);
  throw new Error(message);
}

function checkHost(url: URL, crawl: Crawl) {
  if (url.href.length > 1800 || url.protocol !== "https:" || url.port || url.username || url.password ||
    url.hostname.replace(/^www\./, "") !== crawl.hostname) {
    throw new Error("URL fuera del dominio público de la agencia");
  }
}

async function request(url: URL, init: RequestInit, maxWait: number, crawl?: Crawl) {
  if (crawl) {
    if (crawl.stopped) throw new Error(crawl.issue);
    checkHost(url, crawl);
    const wait = Math.max(0, crawl.nextRequest - Date.now());
    if (crawl.remaining <= 0 || Date.now() + wait + 1000 >= crawl.deadline) {
      crawl.exhausted = true;
      stop(crawl, "Se alcanzó el límite de tiempo o peticiones de la comprobación");
    }
    await sleep(wait);
    crawl.remaining -= 1;
    crawl.requests += 1;
    crawl.nextRequest = Date.now() + crawl.delay;
  }
  const headers = new Headers(init.headers);
  if (crawl) headers.set("User-Agent", `${agent}/2.0 (+https://pisos.isaiahhub.com)`);
  return fetch(url, {
    ...init, headers,
    redirect: crawl ? "manual" : "follow",
    signal: AbortSignal.timeout(Math.max(1000, Math.min(maxWait, (crawl?.deadline ?? Infinity) - Date.now()))),
  });
}

async function readText(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let bytes = 0;
  let result = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return result + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("La respuesta supera el tamaño permitido");
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function robots(url: URL, crawl: Crawl) {
  const cached = robotsCache.get(url.origin);
  if (cached && cached.until > Date.now()) return cached.rules;
  let robotsUrl = new URL("/robots.txt", url);
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await request(robotsUrl, {}, 10_000, crawl);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      robotsUrl = new URL(response.headers.get("location") ?? "", robotsUrl);
      continue;
    }
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      await response.body?.cancel();
      stop(crawl, `robots.txt no está disponible (HTTP ${response.status})`, retryAfter(response.headers.get("retry-after")));
    }
    const content = response.ok ? await readText(response, 512 * 1024) : "";
    if (!response.ok) await response.body?.cancel();
    if (/^\s*(?:<!doctype\s+html|<html\b)/i.test(content)) {
      stop(crawl, "robots.txt devolvió una página HTML");
    }
    const rules = robotsParser(new URL("/robots.txt", url).href, content);
    robotsCache.set(url.origin, { until: Date.now() + 12 * 3_600_000, rules });
    return rules;
  }
  return stop(crawl, "robots.txt excede el límite de redirecciones");
}

async function fetchInCrawl(input: string, init: RequestInit, timeoutMs: number, crawl: Crawl) {
  let url = new URL(input);
  let options = init;
  for (let hop = 0; hop < 4; hop += 1) {
    if (crawl.stopped) throw new Error(crawl.issue);
    checkHost(url, crawl);
    const rules = await robots(url, crawl);
    const crawlDelay = rules.getCrawlDelay(agent) ?? 0;
    if (Number.isFinite(crawlDelay) && crawlDelay * 1000 > crawl.delay) {
      crawl.nextRequest += crawl.requests ? crawlDelay * 1000 - crawl.delay : 0;
      crawl.delay = crawlDelay * 1000;
    }
    if (rules.isAllowed(url.href, agent) === false) stop(crawl, "Ruta no permitida por robots.txt");
    const isGet = !options.method || options.method === "GET";
    const saved = isGet ? crawl.cache.get(url.href) : undefined;
    if (saved !== undefined) return saved;
    const response = await request(url, options, timeoutMs, crawl);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get("location") ?? "", url);
      if ([301, 302, 303].includes(response.status)) options = { headers: options.headers };
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      const message = `HTTP ${response.status} en ${url.pathname.slice(0, 130)}`;
      const retryAt = retryAfter(response.headers.get("retry-after"));
      if ([401, 403, 429, 503].includes(response.status) || retryAt) stop(crawl, message, retryAt);
      throw new Error(message);
    }
    const body = await readText(response, 5 * 1024 * 1024);
    if (/\/cdn-cgi\/challenge-platform\/|id=["']challenge-form|<title>\s*Just a moment/i.test(body)) {
      stop(crawl, "La agencia ha presentado una comprobación de acceso");
    }
    crawl.successes += 1;
    if (isGet && crawl.cache.size < 8 && body.length < 500_000) crawl.cache.set(url.href, body);
    return body;
  }
  return stop(crawl, "La agencia devolvió demasiadas redirecciones");
}

export async function fetchHtmlWithTimeout(url: string, init: RequestInit, timeoutMs = 18_000) {
  const crawl = currentCrawl();
  if (!crawl) {
    const response = await request(new URL(url), init, timeoutMs);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status} en la agencia`);
    }
    return readText(response, 5 * 1024 * 1024);
  }
  const work = crawl.tail.then(() => fetchInCrawl(url, init, timeoutMs, crawl)).catch((error: Error) => {
    const code = (error.cause as { code?: string } | undefined)?.code;
    const message = error.name === "TimeoutError" ? "La agencia tardó demasiado en responder" :
      code && /^[A-Z0-9_]+$/.test(code) ? `Falló la conexión (${code})` : error.message;
    partialCrawl(message, 1);
    throw new Error(message, { cause: error });
  });
  crawl.tail = work.then(() => undefined, () => undefined);
  return work;
}
