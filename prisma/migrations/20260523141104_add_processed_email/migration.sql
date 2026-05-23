-- CreateTable
CREATE TABLE "ProcessedEmail" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'gmail',
    "accountEmail" TEXT NOT NULL,
    "gmailMessageId" TEXT NOT NULL,
    "threadId" TEXT,
    "fromAddress" TEXT,
    "subject" TEXT,
    "source" TEXT,
    "listingId" TEXT,
    "receivedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "errorMessage" TEXT,

    CONSTRAINT "ProcessedEmail_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProcessedEmail_gmailMessageId_key" ON "ProcessedEmail"("gmailMessageId");

-- CreateIndex
CREATE INDEX "ProcessedEmail_accountEmail_idx" ON "ProcessedEmail"("accountEmail");

-- CreateIndex
CREATE INDEX "ProcessedEmail_source_idx" ON "ProcessedEmail"("source");

-- CreateIndex
CREATE INDEX "ProcessedEmail_processedAt_idx" ON "ProcessedEmail"("processedAt");
