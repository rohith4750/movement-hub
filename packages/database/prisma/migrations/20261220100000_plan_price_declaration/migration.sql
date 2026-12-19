-- CreateEnum
CREATE TYPE "TreatmentPlace" AS ENUM ('IN_HUB', 'HOME');

-- AlterTable
ALTER TABLE "TreatmentPlanItem" ADD COLUMN     "days" INTEGER,
ADD COLUMN     "place" "TreatmentPlace",
ADD COLUMN     "price" DECIMAL(10,2),
ADD COLUMN     "discount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discountReason" TEXT;
