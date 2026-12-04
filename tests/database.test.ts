import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL;
test("Persistencia, permisos de datos, cola y bloqueo sobre PostgreSQL aislado", { skip: process.env.WATCHER_TEST_DATABASE !== "isolated" }, async () => {
  if (!url || !/^postgresql:\/\/[^@]+@(?:127\.0\.0\.1|localhost):(?:5544|5545|5546)\//.test(url)) {
    throw new Error("Configura una base de pruebas aislada en un puerto 5544–5546");
  }
  const { prisma } = await import("@/lib/prisma");
  const { upsertListing, markMissingListingsUnavailable } = await import("@/lib/listings");
  const { feedWhere, newsConditions } = await import("@/lib/catalog");
  const { enqueueAgencyEvents, processNotification } = await import("@/lib/notification-queue");
  const { schedulerLock } = await import("@/worker/run");
  const { maintainData } = await import("@/worker/maintenance");
  const key = `qa-${randomUUID()}`;
  const startsAt = new Date();
  const account = (name: string) => `${name}-${key}@example.invalid`;
  const listing = {
    source: key, externalId: "123", url: "https://example.invalid/listing/123",
    title: "Piso de prueba", propertyType: "piso", zoneSlug: key, zoneName: key, price: 250000,
  };
  try {
    const [buyer, other] = await Promise.all([
      prisma.appUser.create({ data: { email: account("a"), sourceKeys: [key], emailEnabled: true, notifyKinds: ["PRICE_DOWN", "AVAILABLE"] } }),
      prisma.appUser.create({ data: { email: account("b"), sourceKeys: [key], maxPrice: 200000, emailEnabled: true, notifyKinds: ["PRICE_DOWN", "AVAILABLE"] } }),
    ]);
    const source = await prisma.watchSource.create({
      data: { key, name: key, baseUrl: "https://example.invalid", listingUrl: listing.url },
    });
    const first = await prisma.$transaction((db) => upsertListing(listing, db));
    assert.ok(first.created && first.eventIds.length === 1);
    const same = await prisma.$transaction((db) => upsertListing(listing, db));
    assert.equal(same.id, first.id);
    assert.deepEqual(same.eventIds, []);
    const lower = await prisma.$transaction((db) => upsertListing({ ...listing, price: 220000 }, db));
    const event = await prisma.listingEvent.findUniqueOrThrow({ where: { id: lower.eventIds[0] } });
    assert.equal(event.kind, "PRICE_DOWN");
    assert.equal(event.oldPrice, 250000);
    assert.equal(event.newPrice, 220000);
    await prisma.listingPersonal.create({ data: { userId: buyer.id, listingId: first.id, savedAt: new Date(), notes: "privado", seenAt: new Date(), dismissedAt: new Date() } });
    assert.equal(await prisma.listingPersonal.count({ where: { userId: other.id, listingId: first.id } }), 0);
    assert.equal(await prisma.listing.count({ where: { id: first.id, AND: newsConditions(buyer) } }), 0);
    await prisma.$transaction((db) => enqueueAgencyEvents(db, key, lower.eventIds));
    await prisma.$transaction((db) => enqueueAgencyEvents(db, key, lower.eventIds));
    assert.equal(await prisma.notificationJob.count({ where: { userId: other.id } }), 0);
    const job = await prisma.notificationJob.findFirstOrThrow({ where: { userId: buyer.id, status: "PENDING" } });
    assert.equal(await prisma.notificationJob.count({ where: { userId: buyer.id } }), 1);
    // El ensayo nunca usa el SMTP de producción.
    for (const variable of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_PASS"]) delete process.env[variable];
    const leased = await prisma.notificationJob.update({
      where: { id: job.id }, data: { status: "SENDING", attempts: 1, leaseUntil: new Date(Date.now() + 90_000) },
    });
    await processNotification(leased);
    const waiting = await prisma.notificationJob.findUniqueOrThrow({ where: { id: job.id } });
    assert.equal(waiting.status, "PENDING");
    assert.ok(waiting.nextAttemptAt > waiting.createdAt);
    await prisma.listing.update({ where: { id: first.id }, data: { missingChecks: 2, lastSeenAt: new Date(Date.now() - 25 * 3_600_000) } });
    assert.deepEqual(await prisma.$transaction((db) => markMissingListingsUnavailable(key, [], [key], db)), []);
    assert.deepEqual(await prisma.$transaction((db) => markMissingListingsUnavailable(key, ["anuncio-distinto"], ["otra-zona"], db)), []);
    assert.equal((await prisma.$transaction((db) => markMissingListingsUnavailable(key, ["anuncio-distinto"], [key], db))).length, 1);
    assert.equal((await prisma.listing.findUniqueOrThrow({ where: { id: first.id } })).status, "UNAVAILABLE");
    const countIn = (view: Parameters<typeof feedWhere>[1]) => prisma.listing.count({
      where: { id: first.id, ...feedWhere(buyer, view, {}) },
    });
    for (const view of ["new", "saved", "history"] as const) assert.equal(await countIn(view), 0);
    assert.equal(await countIn("unavailable"), 1);
    const firstRemoval = await prisma.listing.findUniqueOrThrow({ where: { id: first.id } });
    assert.ok(firstRemoval.unavailableSince);
    const returned = await prisma.$transaction(async (db) => {
      const result = await upsertListing({ ...listing, price: 220000 }, db);
      await enqueueAgencyEvents(db, key + ":return", result.eventIds);
      return result;
    });
    assert.equal(returned.id, first.id);
    assert.equal((await prisma.listingEvent.findUniqueOrThrow({ where: { id: returned.eventIds[0] } })).kind, "AVAILABLE");
    const personal = await prisma.listingPersonal.findFirstOrThrow({ where: { listingId: first.id } });
    assert.equal(personal.seenAt, null);
    assert.equal(personal.dismissedAt, null);
    assert.ok(personal.savedAt);
    assert.equal(personal.notes, "privado");
    assert.equal(await countIn("new"), 1);
    assert.equal(await countIn("saved"), 1);
    assert.equal(await countIn("unavailable"), 0);
    assert.equal(await prisma.notificationJob.count({ where: { userId: buyer.id, eventIds: { has: returned.eventIds[0] } } }), 1);
    assert.equal(await prisma.notificationJob.count({ where: { userId: other.id, eventIds: { has: returned.eventIds[0] } } }), 0);

    const secondCheck = new Date(+firstRemoval.unavailableSince + 2_000);
    await prisma.$transaction((db) => upsertListing({ ...listing, price: 220000, status: "UNAVAILABLE" }, db, secondCheck));
    const secondRemoval = await prisma.listing.findUniqueOrThrow({ where: { id: first.id } });
    assert.equal(+secondRemoval.firstSeenAt, +firstRemoval.firstSeenAt);
    assert.ok(secondRemoval.unavailableSince && secondRemoval.unavailableSince > firstRemoval.unavailableSince);
    const day = 86_400_000;
    const eligibleAt = new Date(+secondRemoval.unavailableSince + 90 * day);
    const covered = ["another"];
    const checkAbsence = (at: Date) => prisma.$transaction(async (db) => {
      await markMissingListingsUnavailable(key, covered, [key], db, at);
      await db.watchSource.update({ where: { id: source.id }, data: { lastSuccessAt: at, lastResult: "NO_NEWS" } });
    });
    await checkAbsence(new Date(+eligibleAt - 1));
    await maintainData(eligibleAt);
    assert.equal(await countIn("unavailable"), 1);
    await checkAbsence(eligibleAt);
    for (const result of ["PARTIAL", "UNREACHABLE"] as const) {
      await prisma.watchSource.update({ where: { id: source.id }, data: { lastResult: result } });
      await maintainData(eligibleAt);
      assert.equal(await countIn("unavailable"), 1);
    }
    await checkAbsence(eligibleAt);
    const active = await prisma.$transaction((db) => upsertListing({ ...listing, externalId: "another" }, db));
    await maintainData(eligibleAt);
    assert.equal(await countIn("unavailable"), 0);
    assert.equal(await prisma.listingPersonal.count({ where: { listingId: first.id } }), 0);
    assert.equal(await prisma.listingEvent.count({ where: { listingId: first.id } }), 0);
    assert.ok(await prisma.listing.findUnique({ where: { id: active.id } }));

    const lock = await schedulerLock();
    assert.ok(lock);
    try { assert.equal(await schedulerLock(), null); } finally { await lock.end(); }
    const old = new Date(+startsAt - 16 * 86_400_000);
    await prisma.scanRun.createMany({ data: [
      { source: key, ok: true, finishedAt: old },
      { source: key, errorMessage: "fallo simulado", sourceStats: { requests: 2 }, finishedAt: old },
    ] });
    await maintainData(startsAt);
    const retained = await prisma.scanRun.findMany({ where: { source: key } });
    assert.equal(retained.length, 1);
    assert.equal(retained[0].errorMessage, "fallo simulado");
    assert.equal(retained[0].sourceStats, null);
  } finally {
    await prisma.notificationJob.deleteMany({ where: { dedupeKey: { startsWith: key + ":" } } });
    await prisma.appUser.deleteMany({ where: { email: { in: [account("a"), account("b")] } } });
    await prisma.listing.deleteMany({ where: { source: key } });
    await prisma.zone.deleteMany({ where: { slug: key } });
    await prisma.scanRun.deleteMany({ where: { source: key } });
    await prisma.watchSource.deleteMany({ where: { key } });
    await prisma.$disconnect();
  }
});
