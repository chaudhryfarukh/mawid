import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * Every tenant-owned table carries clinic_id, and child rows reference their
 * parents through (clinic_id, id) composite foreign keys. That makes it
 * impossible at the database level to attach clinic A's practitioner to an
 * appointment in clinic B, even if a query forgets a filter.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
};

export const staffRole = pgEnum("staff_role", ["owner", "staff"]);
/**
 * "completed" and "no_show" are recorded by staff once a visit has started.
 * Every status except "cancelled" keeps holding the practitioner's time.
 */
export const appointmentStatus = pgEnum("appointment_status", ["booked", "cancelled", "completed", "no_show"]);

export const clinics = pgTable(
  "clinics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    addressEn: text("address_en").notNull().default(""),
    addressAr: text("address_ar").notNull().default(""),
    phone: text("phone"),
    timeZone: text("time_zone").notNull(),
    /** ISO 3166-1 alpha-2; used to read local-format phone numbers. */
    country: char("country", { length: 2 }).notNull(),
    /** ISO 4217. Fixed once services are priced: changing it would reinterpret every stored amount. */
    currency: char("currency", { length: 3 }).notNull(),
    slotIntervalMinutes: smallint("slot_interval_minutes").notNull().default(15),
    minNoticeMinutes: integer("min_notice_minutes").notNull().default(120),
    maxAdvanceDays: smallint("max_advance_days").notNull().default(60),
    ...timestamps,
  },
  (t) => [
    check("clinics_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("clinics_slot_interval", sql`${t.slotIntervalMinutes} between 5 and 120`),
    check("clinics_min_notice", sql`${t.minNoticeMinutes} >= 0`),
    check("clinics_max_advance", sql`${t.maxAdvanceDays} between 1 and 365`),
    check("clinics_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export const staff = pgTable(
  "staff",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: staffRole("role").notNull().default("staff"),
    ...timestamps,
  },
  (t) => [uniqueIndex("staff_email_key").on(sql`lower(${t.email})`), index("staff_clinic_idx").on(t.clinicId)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 of the cookie value; the raw token never touches the database. */
    id: text("id").primaryKey(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("sessions_staff_idx").on(t.staffId)],
);

export const practitioners = pgTable(
  "practitioners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    titleEn: text("title_en").notNull().default(""),
    titleAr: text("title_ar").notNull().default(""),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [unique("practitioners_clinic_id_key").on(t.clinicId, t.id)],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    nameEn: text("name_en").notNull(),
    nameAr: text("name_ar").notNull(),
    durationMinutes: smallint("duration_minutes").notNull(),
    bufferMinutes: smallint("buffer_minutes").notNull().default(0),
    /** In the clinic currency's minor unit. */
    priceMinor: integer("price_minor").notNull(),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    unique("services_clinic_id_key").on(t.clinicId, t.id),
    check("services_price", sql`${t.priceMinor} >= 0`),
    check("services_duration", sql`${t.durationMinutes} between 5 and 480`),
    check("services_buffer", sql`${t.bufferMinutes} between 0 and 120`),
  ],
);

export const practitionerServices = pgTable(
  "practitioner_services",
  {
    clinicId: uuid("clinic_id").notNull(),
    practitionerId: uuid("practitioner_id").notNull(),
    serviceId: uuid("service_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.practitionerId, t.serviceId] }),
    foreignKey({
      name: "practitioner_services_practitioner_fk",
      columns: [t.clinicId, t.practitionerId],
      foreignColumns: [practitioners.clinicId, practitioners.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "practitioner_services_service_fk",
      columns: [t.clinicId, t.serviceId],
      foreignColumns: [services.clinicId, services.id],
    }).onDelete("cascade"),
  ],
);

export const workingHours = pgTable(
  "working_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id").notNull(),
    practitionerId: uuid("practitioner_id").notNull(),
    /** 0 = Sunday ... 6 = Saturday. */
    weekday: smallint("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
  },
  (t) => [
    index("working_hours_practitioner_idx").on(t.practitionerId, t.weekday),
    check("working_hours_weekday", sql`${t.weekday} between 0 and 6`),
    check("working_hours_order", sql`${t.endTime} > ${t.startTime}`),
    foreignKey({
      name: "working_hours_practitioner_fk",
      columns: [t.clinicId, t.practitionerId],
      foreignColumns: [practitioners.clinicId, practitioners.id],
    }).onDelete("cascade"),
  ],
);

export const timeOff = pgTable(
  "time_off",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    /** Null means the whole clinic is closed. */
    practitionerId: uuid("practitioner_id"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    reason: text("reason").notNull().default(""),
    ...timestamps,
  },
  (t) => [
    index("time_off_clinic_range_idx").on(t.clinicId, t.startsAt),
    check("time_off_order", sql`${t.endsAt} > ${t.startsAt}`),
    foreignKey({
      name: "time_off_practitioner_fk",
      columns: [t.clinicId, t.practitionerId],
      foreignColumns: [practitioners.clinicId, practitioners.id],
    }).onDelete("cascade"),
  ],
);

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    practitionerId: uuid("practitioner_id").notNull(),
    serviceId: uuid("service_id").notNull(),
    reference: text("reference").notNull(),
    status: appointmentStatus("status").notNull().default("booked"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** endsAt plus the service buffer at booking time; what the overlap constraint protects. */
    heldUntil: timestamp("held_until", { withTimezone: true }).notNull(),
    patientName: text("patient_name").notNull(),
    patientPhone: text("patient_phone").notNull(),
    patientEmail: text("patient_email"),
    locale: text("locale").notNull(),
    /** Client-generated key so a double-submitted form returns the first booking. */
    requestId: uuid("request_id").notNull(),
    /** Bumped on every reschedule; the calendar attachment's SEQUENCE. */
    revision: smallint("revision").notNull().default(0),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    unique("appointments_reference_key").on(t.clinicId, t.reference),
    unique("appointments_request_key").on(t.clinicId, t.requestId),
    index("appointments_clinic_start_idx").on(t.clinicId, t.startsAt),
    check("appointments_order", sql`${t.endsAt} > ${t.startsAt} and ${t.heldUntil} >= ${t.endsAt}`),
    check("appointments_locale", sql`${t.locale} in ('ar', 'en')`),
    check("appointments_phone_e164", sql`${t.patientPhone} ~ '^\\+[1-9][0-9]{6,14}$'`),
    foreignKey({
      name: "appointments_practitioner_fk",
      columns: [t.clinicId, t.practitionerId],
      foreignColumns: [practitioners.clinicId, practitioners.id],
    }),
    foreignKey({
      name: "appointments_service_fk",
      columns: [t.clinicId, t.serviceId],
      foreignColumns: [services.clinicId, services.id],
    }),
  ],
);

export const auditActorKind = pgEnum("audit_actor_kind", ["staff", "patient"]);

/**
 * Who changed what, written in the same transaction as the change itself.
 * The actor's name is copied in so an entry still reads correctly after the
 * account is renamed or removed; details hold what the action needs to be
 * described later (names in both languages, times as ISO instants).
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    actorKind: auditActorKind("actor_kind").notNull(),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    subjectId: uuid("subject_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [index("audit_log_clinic_created_idx").on(t.clinicId, t.createdAt.desc())],
);

/**
 * Fixed-window counters for rate limiting. `bucket` is the limit's name plus
 * an HMAC of the key (an IP address or phone number), so the table never
 * holds either in the clear.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    hits: integer("hits").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.bucket, t.windowStart] }), index("rate_limits_window_idx").on(t.windowStart)],
);

export type Clinic = typeof clinics.$inferSelect;
export type Practitioner = typeof practitioners.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Appointment = typeof appointments.$inferSelect;
export type StaffMember = typeof staff.$inferSelect;
export type StaffRole = (typeof staffRole.enumValues)[number];
export type AppointmentStatus = (typeof appointmentStatus.enumValues)[number];
