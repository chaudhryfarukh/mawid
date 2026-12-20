-- Clinics created before pricing get a currency from their country where that
-- is unambiguous; any other row leaves currency null and SET NOT NULL fails,
-- which is the point: someone has to decide.
ALTER TABLE "clinics" ADD COLUMN "currency" char(3);--> statement-breakpoint
UPDATE "clinics" SET "currency" = CASE "country" WHEN 'SA' THEN 'SAR' WHEN 'CA' THEN 'CAD' END;--> statement-breakpoint
ALTER TABLE "clinics" ALTER COLUMN "currency" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "price_minor" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "price_minor" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "clinics" ADD CONSTRAINT "clinics_currency_format" CHECK ("clinics"."currency" ~ '^[A-Z]{3}$');--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_price" CHECK ("services"."price_minor" >= 0);
