-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'USER');

-- CreateEnum
CREATE TYPE "ListingEventKind" AS ENUM ('DETECTED', 'PRICE_DOWN', 'PRICE_UP', 'UNAVAILABLE', 'AVAILABLE');

-- CreateEnum
CREATE TYPE "ScanResult" AS ENUM ('NO_NEWS', 'NEW_LISTINGS', 'PARTIAL', 'UNREACHABLE', 'PERSISTENT_ERROR');

-- CreateEnum
CREATE TYPE "DeliveryChannel" AS ENUM ('EMAIL', 'PUSH');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "WatchSource" ADD COLUMN     "baselineReady" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "consecutiveErrors" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastResult" "ScanResult",
ADD COLUMN     "lastSuccessAt" TIMESTAMP(3),
ADD COLUMN     "manualRequestedAt" TIMESTAMP(3),
ADD COLUMN     "nextScanAt" TIMESTAMP(3),
ADD COLUMN     "scanIntervalMinutes" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "ScanRun" ADD COLUMN     "result" "ScanResult";

-- CreateTable
CREATE TABLE "AppUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "accessSubject" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "zoneSlugs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "propertyTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minPrice" INTEGER,
    "maxPrice" INTEGER,
    "minArea" INTEGER,
    "minRooms" INTEGER,
    "excludedKeywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailDestination" TEXT,
    "emailTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notifyKinds" "ListingEventKind"[] DEFAULT ARRAY['DETECTED', 'PRICE_DOWN']::"ListingEventKind"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ListingPersonal" (
    "userId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3),
    "savedAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),
    "notes" TEXT,

    CONSTRAINT "ListingPersonal_pkey" PRIMARY KEY ("userId","listingId")
);

-- CreateTable
CREATE TABLE "ListingEvent" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "kind" "ListingEventKind" NOT NULL,
    "oldPrice" INTEGER,
    "newPrice" INTEGER,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationJob" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "eventIds" TEXT[],
    "channel" "DeliveryChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "NotificationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationStatus" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OperationStatus_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "AppUser_email_key" ON "AppUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AppUser_accessSubject_key" ON "AppUser"("accessSubject");

-- CreateIndex
CREATE INDEX "ListingPersonal_userId_savedAt_idx" ON "ListingPersonal"("userId", "savedAt");

-- CreateIndex
CREATE INDEX "ListingPersonal_listingId_idx" ON "ListingPersonal"("listingId");

-- CreateIndex
CREATE INDEX "ListingEvent_listingId_occurredAt_idx" ON "ListingEvent"("listingId", "occurredAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationJob_dedupeKey_key" ON "NotificationJob"("dedupeKey");

-- CreateIndex
CREATE INDEX "NotificationJob_status_nextAttemptAt_idx" ON "NotificationJob"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "NotificationJob_finishedAt_idx" ON "NotificationJob"("finishedAt");

-- CreateIndex
CREATE INDEX "ScanRun_source_startedAt_idx" ON "ScanRun"("source", "startedAt" DESC);

-- AddForeignKey
ALTER TABLE "ListingPersonal" ADD CONSTRAINT "ListingPersonal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListingPersonal" ADD CONSTRAINT "ListingPersonal_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListingEvent" ADD CONSTRAINT "ListingEvent_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationJob" ADD CONSTRAINT "NotificationJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationJob" ADD CONSTRAINT "NotificationJob_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "PushSubscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Se conoce la fecha de detección histórica, pero no su precio en aquel momento.
INSERT INTO "ListingEvent" (id, "listingId", kind, "occurredAt")
SELECT 'legacy_' || id, id, 'DETECTED', "firstSeenAt" FROM "Listing"
ON CONFLICT DO NOTHING;

CREATE TABLE "CrawlDetail" (
  "source" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "matched" BOOLEAN NOT NULL,
  CONSTRAINT "CrawlDetail_pkey" PRIMARY KEY ("source", "url")
);
CREATE INDEX "CrawlDetail_checkedAt_idx" ON "CrawlDetail"("checkedAt");
CREATE INDEX "Listing_source_url_idx" ON "Listing"("source", "url");

-- Frecuencias conservadoras para conectores con paginación y fichas individuales.
UPDATE "WatchSource" SET "scanIntervalMinutes" = CASE
  WHEN key IN ('elkano', 'chomon') THEN 30
  WHEN key IN ('ankar', 'casalist', 'galea', 'lacasa', 'pisosleioa', 'irizar') THEN 20
  WHEN key = 'inmohappy' THEN 60
  ELSE 10
END;
