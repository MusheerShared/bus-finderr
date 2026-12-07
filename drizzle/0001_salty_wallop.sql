ALTER TABLE "stops" ALTER COLUMN "geocode_source" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "stops" ALTER COLUMN "geocode_source" SET DEFAULT 'manual';