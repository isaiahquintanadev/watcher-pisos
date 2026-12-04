import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { inCrawl, newCrawl, retryAfter, fetchHtmlWithTimeout } from "@/lib/fetch-html";
import { validPushEndpoint } from "@/lib/push-config";
import { madridMidnight } from "@/lib/format";

test("Access exige firma, audiencia, caducidad e identidad humana", async (t) => {
  const issuer = "https://watcher-test.cloudflareaccess.com";
  process.env.CF_ACCESS_ISSUER = issuer;
  process.env.CF_ACCESS_AUDIENCE = "watcher-test-audience";
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const key = { ...await exportJWK(publicKey), kid: "local", alg: "RS256" };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, issuer + "/cdn-cgi/access/certs");
    return Response.json({ keys: [key] });
  });
  const { accessIdentity } = await import("@/lib/access");
  const sign = (audience: string, expiry: number, type = "app") => new SignJWT({ type, email: "ADMIN@EXAMPLE.INVALID" })
    .setProtectedHeader({ alg: "RS256", kid: "local" }).setSubject("test-user").setIssuer(issuer)
    .setExpirationTime(expiry).setAudience(audience).sign(privateKey);
  const now = Math.floor(Date.now() / 1000);
  const valid = await sign("watcher-test-audience", now + 60);
  assert.deepEqual(await accessIdentity(valid), { email: "admin@example.invalid", subject: "test-user" });
  assert.equal(await accessIdentity(await sign("wrong-audience", now + 60)), null);
  assert.equal(await accessIdentity(await sign("watcher-test-audience", now - 60)), null);
  assert.equal(await accessIdentity(await sign("watcher-test-audience", now + 60, "service")), null);
  const [header, payload, signature] = valid.split(".");
  assert.equal(await accessIdentity(`${header}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`), null);
  assert.equal(await accessIdentity(null), null);
});

test("El rastreador aplica robots y contabiliza un bloqueo antes de entrar al índice", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.pathname, "/robots.txt");
    return new Response("User-agent: *\nDisallow: /privado");
  });
  const crawl = newCrawl("https://agency.example/", 2);
  await assert.rejects(inCrawl(crawl, () => fetchHtmlWithTimeout("https://agency.example/privado", {})), /robots/);
  assert.equal(crawl.requests, 1);
  assert.equal(crawl.stopped, true);
  assert.equal(retryAfter("120", 10_000), 130_000);
  assert.equal(retryAfter("Fri, 04 Dec 2026 10:00:00 GMT"), Date.parse("2026-12-04T10:00:00Z"));
});

test("Fechas locales y origen de suscripciones push", () => {
  assert.equal(madridMidnight(new Date("2026-08-03T22:30:00Z")).toISOString(), "2026-08-03T22:00:00.000Z");
  assert.equal(madridMidnight(new Date("2026-12-03T23:30:00Z")).toISOString(), "2026-12-03T23:00:00.000Z");
  assert.ok(validPushEndpoint("https://fcm.googleapis.com/fcm/send/test"));
  assert.ok(validPushEndpoint("https://web.push.apple.com/test"));
  assert.equal(validPushEndpoint("https://fcm.googleapis.com.example.invalid/test"), false);
  assert.equal(validPushEndpoint("https://127.0.0.1/test"), false);
  assert.equal(validPushEndpoint("https://fcm.googleapis.com:81/test"), false);
});

test("Irizar conserva la referencia al leer el listado de un municipio", async () => {
  process.env.DATABASE_URL ||= "postgresql://test:test@127.0.0.1:5544/test";
  const { parseIrizarCards } = await import("@/worker/sources/local-real-estate/irizar");
  const now = new Date();
  const html = `<div id="list_properties_search_type_4"><article class="card-data" data-name="IRBTEST">
    <a href="/es/propiedad/IRBTEST"><h3 class="title-text-card-search">Piso de prueba</h3></a>
    <p class="address-text-card-search">Erandio, Bizkaia</p>
    <p class="desc-text-card-search-list">Vivienda de 95 m²</p>
    <section class="features1-text-card-search">3 <i title="Habitaciones"></i><i title="Ascensor"></i></section>
    <div class="price-text-card-search">298.000 €</div></article></div>`;
  const result = parseIrizarCards(html, new URL("https://www.irizar.es/es/buscador"), { zones: [{
    id: "zone", slug: "erandio", name: "Erandio", keywords: ["erandio"], postalCodes: [],
    createdAt: now, updatedAt: now, isActive: true, priority: 1,
  }] });
  assert.equal(result.recognized, true);
  assert.deepEqual(result.listings.map(({ externalId, price, rooms, area }) => ({ externalId, price, rooms, area })),
    [{ externalId: "IRBTEST", price: 298000, rooms: 3, area: 95 }]);
});

test("Las tarjetas conservan tipos y referencias y descartan menciones geográficas incidentales", async () => {
  process.env.DATABASE_URL ||= "postgresql://test:test@127.0.0.1:5544/test";
  const { load } = await import("cheerio");
  const { findCatalogZone } = await import("@/lib/search-config");
  const { parseCatalogCards } = await import("@/worker/sources/local-real-estate/catalog-cards");
  const now = new Date();
  const zones = ["astrabudua", "erandio", "leioa"].map((slug) => ({
    id: slug, slug, name: slug, keywords: [slug], postalCodes: [],
    createdAt: now, updatedAt: now, isActive: true, priority: 1,
  }));
  assert.equal(findCatalogZone("Astrabudúa, Erandio", "", { zones })?.slug, "astrabudua");
  assert.equal(findCatalogZone("Altzaga-Erandio", "", { zones })?.slug, "erandio");
  assert.equal(findCatalogZone("Altzaga, Gipuzkoa", "", { zones }), undefined);
  assert.equal(findCatalogZone("Lamiako", "", { zones })?.slug, "leioa");
  assert.equal(findCatalogZone("Getxo", "Vivienda a pocos minutos de Leioa", { zones }), undefined);

  const listingUrl = "https://agencia.example/inmuebles/";
  const catalog = {
    key: "agencia", name: "Agencia de prueba", listingUrl, scanIntervalMinutes: 30, crawlDelaySeconds: 5,
    layout: { cards: "article", link: "h2 a", title: "h2", location: "address", price: ".precio", id: /\/(\d+)$/ },
  };
  const result = parseCatalogCards(load(`
    <article><h2><a href="/inmueble/123">Piso con garaje</a></h2>
      <address>Lejona, Bizkaia</address><span class="precio">245.000,00 €</span> 82,3 m² · 3 dormitorios
      <img src="/foto.jpg"></article>
    <article><h2>Tarjeta incompleta</h2></article>
    <article><h2><a href="https://otro.example/inmueble/234">Anuncio externo</a></h2></article>
  `), new URL(listingUrl), catalog, { zones });
  assert.equal(result.errors, 2);
  assert.deepEqual(result.listings.map(({ externalId, price, rooms, area, zoneSlug, propertyType }) =>
    ({ externalId, price, rooms, area, zoneSlug, propertyType })), [
    { externalId: "123", price: 245000, rooms: 3, area: 82, zoneSlug: "leioa", propertyType: "piso" },
  ]);
});

test("Amuriza guarda cada página antes de pedir la siguiente y conserva los filtros", async (t) => {
  process.env.DATABASE_URL ||= "postgresql://test:test@127.0.0.1:5544/test";
  const { fetchAmurizaPages } = await import("@/worker/sources/local-real-estate/amuriza");
  const now = new Date();
  const zones = ["astrabudua", "erandio", "leioa"].map((slug) => ({
    id: slug, slug, name: slug, keywords: [slug], postalCodes: [], priority: 1,
    isActive: true, createdAt: now, updatedAt: now,
  }));
  const saved: string[][] = [];
  let outage = false;
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.deepEqual(url.searchParams.getAll("s_locations[]"), ["l7524", "l7553"]);
    const page = url.searchParams.get("page") ?? "1";
    if (page === "2") {
      assert.deepEqual(saved, [["AMR1"]]);
      if (outage) return new Response(null, { status: 503 });
    }
    const zone = page === "1" ? "Astrabudua, Erandio" : "Leioa";
    return new Response(`<div id="results_list"><div id="s_list_head"><p class="s-list-head-count">2 Inmuebles</p></div>
      <article class="card-data"><a href="/es/propiedad/AMR${page}">Ver ficha</a>
        <h2 class="title-text-card-search">Piso en ${zone}</h2><p class="address-text-card-search">${zone}</p>
      </article><a class="page-next" href="/es/buscador?page=${Number(page) + 1}">Siguiente</a></div>`);
  });
  const save = async (listings: { externalId: string }[]) => { saved.push(listings.map(({ externalId }) => externalId)); };

  await fetchAmurizaPages({ zones }, save);
  assert.deepEqual(saved, [["AMR1"], ["AMR2"]]);
  assert.equal(fetchMock.mock.callCount(), 2);

  saved.length = 0;
  outage = true;
  await assert.rejects(fetchAmurizaPages({ zones }, save), /HTTP 503/);
  assert.deepEqual(saved, [["AMR1"]]);
});
