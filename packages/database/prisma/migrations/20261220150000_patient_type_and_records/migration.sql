-- Patient type is now Hub / Home only (walk-in is a booking source, not a patient type).
-- Everyone becomes HUB, then patients who have had any home visit become HOME.
CREATE TYPE "PatientType_new" AS ENUM ('HUB', 'HOME');
ALTER TABLE "Patient" ALTER COLUMN "patientType" DROP DEFAULT;
ALTER TABLE "Patient" ALTER COLUMN "patientType" TYPE "PatientType_new" USING ('HUB'::"PatientType_new");
DROP TYPE "PatientType";
ALTER TYPE "PatientType_new" RENAME TO "PatientType";
ALTER TABLE "Patient" ALTER COLUMN "patientType" SET DEFAULT 'HUB';
UPDATE "Patient" p SET "patientType" = 'HOME' WHERE EXISTS (SELECT 1 FROM "HomeVisit" h WHERE h."patientId" = p."id");

-- CreateTable
CREATE TABLE "PatientRecord" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "PatientRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PatientRecord_patientId_createdAt_idx" ON "PatientRecord"("patientId", "createdAt");

-- AddForeignKey
ALTER TABLE "PatientRecord" ADD CONSTRAINT "PatientRecord_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientRecord" ADD CONSTRAINT "PatientRecord_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
