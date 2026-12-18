-- AlterEnum
ALTER TYPE "LeaveStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LEAVE_UPDATE';

-- AlterTable
ALTER TABLE "TherapistLeave" ADD COLUMN     "days" DECIMAL(5,1) NOT NULL DEFAULT 0,
ADD COLUMN     "unpaidDays" DECIMAL(5,1) NOT NULL DEFAULT 0,
ADD COLUMN     "halfDay" TEXT,
ADD COLUMN     "decidedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LeaveAllowance" (
    "id" TEXT NOT NULL,
    "therapistId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "days" DECIMAL(5,1) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeaveAllowance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeaveAllowance_therapistId_year_key" ON "LeaveAllowance"("therapistId", "year");

-- AddForeignKey
ALTER TABLE "LeaveAllowance" ADD CONSTRAINT "LeaveAllowance_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "Therapist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
