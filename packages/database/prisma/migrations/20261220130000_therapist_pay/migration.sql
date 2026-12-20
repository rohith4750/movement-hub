-- AlterTable
ALTER TABLE "HospitalSetting" ADD COLUMN     "homeVisitTherapistPct" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "TherapistPay" (
    "therapistId" TEXT NOT NULL,
    "monthlySalary" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TherapistPay_pkey" PRIMARY KEY ("therapistId")
);

-- AddForeignKey
ALTER TABLE "TherapistPay" ADD CONSTRAINT "TherapistPay_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "Therapist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

