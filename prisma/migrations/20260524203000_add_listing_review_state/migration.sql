ALTER TABLE "Listing" ADD COLUMN "seenAt" TIMESTAMP(3);
ALTER TABLE "Listing" ADD COLUMN "dismissedAt" TIMESTAMP(3);

UPDATE "Listing" SET "seenAt" = NOW() WHERE "seenAt" IS NULL;

CREATE INDEX "Listing_seenAt_idx" ON "Listing"("seenAt");
CREATE INDEX "Listing_dismissedAt_idx" ON "Listing"("dismissedAt");
