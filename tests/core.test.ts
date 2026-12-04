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
