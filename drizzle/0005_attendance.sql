ALTER TYPE "public"."appointment_status" ADD VALUE 'completed';--> statement-breakpoint
ALTER TYPE "public"."appointment_status" ADD VALUE 'no_show';--> statement-breakpoint
-- A visit marked completed or no-show still occupied its time; only a
-- cancellation releases it. Matching on "<> 'cancelled'" rather than listing
-- the new values also keeps this valid inside the migration's transaction,
-- where Postgres won't let freshly added enum values be used yet.
ALTER TABLE "appointments" DROP CONSTRAINT "appointments_no_overlap";--> statement-breakpoint
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "practitioner_id" WITH =,
    tstzrange("starts_at", "held_until", '[)') WITH &&
  )
  WHERE ("status" <> 'cancelled');
