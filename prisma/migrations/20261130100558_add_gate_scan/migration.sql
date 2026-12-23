-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaRecoveryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "GateScan" (
    "id" TEXT NOT NULL,
    "scanNumber" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "serialId" TEXT,
    "scannedById" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" TEXT NOT NULL,
    "deviceInfo" TEXT,
    "location" TEXT,
    "notes" TEXT,
    "rawPayload" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GateScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GateScan_scanNumber_key" ON "GateScan"("scanNumber");

-- CreateIndex
CREATE INDEX "GateScan_matchId_scannedAt_idx" ON "GateScan"("matchId", "scannedAt");

-- CreateIndex
CREATE INDEX "GateScan_serialId_idx" ON "GateScan"("serialId");

-- CreateIndex
CREATE INDEX "GateScan_scannedById_idx" ON "GateScan"("scannedById");

-- CreateIndex
CREATE INDEX "GateScan_result_idx" ON "GateScan"("result");

-- AddForeignKey
ALTER TABLE "GateScan" ADD CONSTRAINT "GateScan_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GateScan" ADD CONSTRAINT "GateScan_serialId_fkey" FOREIGN KEY ("serialId") REFERENCES "TicketSerial"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GateScan" ADD CONSTRAINT "GateScan_scannedById_fkey" FOREIGN KEY ("scannedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
