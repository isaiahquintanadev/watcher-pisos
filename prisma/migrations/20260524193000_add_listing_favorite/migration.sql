ALTER TABLE "Listing" ADD COLUMN "isFavorite" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Listing_isFavorite_idx" ON "Listing"("isFavorite");
