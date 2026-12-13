-- AlterTable
UPDATE "Revision" SET "checksum" = '' WHERE "checksum" IS NULL;
ALTER TABLE "Revision" ALTER COLUMN "checksum" SET NOT NULL,
ALTER COLUMN "checksum" SET DEFAULT '';
