-- AlterTable
ALTER TABLE "SearchSettings" ADD COLUMN     "notificationEmail" TEXT,
ADD COLUMN     "notificationTypes" TEXT[] DEFAULT ARRAY['piso']::TEXT[];
