BEGIN;

ALTER TABLE "Listing" ADD COLUMN "unavailableSince" TIMESTAMP(3),
ADD COLUMN "absenceCheckedAt" TIMESTAMP(3);

UPDATE "Listing" AS listing
SET "unavailableSince" = COALESCE(
  (SELECT MAX(event."occurredAt") FROM "ListingEvent" AS event
   WHERE event."listingId" = listing.id AND event.kind = 'UNAVAILABLE'),
  listing."lastCheckedAt"
)
WHERE listing.status = 'UNAVAILABLE';

CREATE INDEX "Listing_unavailableSince_idx" ON "Listing"("unavailableSince");

-- Restablecimiento único de los datos personales de pruebas, incluidos los campos heredados.
DELETE FROM "ListingPersonal";
UPDATE "Listing"
SET "seenAt" = NULL, "dismissedAt" = NULL, "isFavorite" = false, "userNotes" = NULL
WHERE "seenAt" IS NOT NULL OR "dismissedAt" IS NOT NULL OR "isFavorite" OR "userNotes" IS NOT NULL;

COMMIT;
