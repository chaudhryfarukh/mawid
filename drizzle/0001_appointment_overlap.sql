-- One practitioner cannot hold two live appointments whose occupied ranges
-- overlap. held_until already includes the service buffer, and '[)' makes
-- back-to-back appointments legal. Cancelled rows drop out of the constraint
-- so the slot can be booked again.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "appointments"
  ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "practitioner_id" WITH =,
    tstzrange("starts_at", "held_until", '[)') WITH &&
  )
  WHERE ("status" = 'booked');
