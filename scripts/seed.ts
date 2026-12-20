/*
 * Two fictional clinics with staff, schedules and a few appointments around
 * today, so the booking page and the staff calendar have something to show.
 * Wipes the target database first; refuses to run in production.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { availableSlots } from "@/lib/availability";
import { toMinor } from "@/lib/money";
import { newReference } from "@/lib/reference";
import { addDays, addMinutes, todayIn, zonedToInstant, type WallTime } from "@/lib/time";
import { hashPassword } from "@/server/auth";
import { closeDb, db } from "@/server/db";
import {
  appointments,
  clinics,
  practitioners,
  practitionerServices,
  services,
  staff,
  timeOff,
  workingHours,
} from "@/server/schema";

const DEMO_PASSWORD = "mawid-demo-2026";

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("refusing to seed with NODE_ENV=production (pass --force if you really mean it)");
  process.exit(1);
}

type Hours = Record<number, [WallTime, WallTime][]>;

interface ClinicSpec {
  clinic: typeof clinics.$inferInsert;
  staff: { email: string; name: string; role: "owner" | "staff" }[];
  /** Prices in major units of the clinic currency. */
  services: { key: string; nameEn: string; nameAr: string; durationMinutes: number; bufferMinutes: number; price: number }[];
  practitioners: {
    key: string;
    nameEn: string;
    nameAr: string;
    titleEn: string;
    titleAr: string;
    services: string[];
    hours: Hours;
  }[];
  /** [days from today, local time, practitioner, service, patient name, phone] */
  bookings: [number, WallTime, string, string, string, string][];
  closures: { inDays: number; days: number; reason: string; practitioner?: string }[];
}

const sunToThu = (windows: [WallTime, WallTime][]): Hours => Object.fromEntries([0, 1, 2, 3, 4].map((d) => [d, windows]));
const monToFri = (windows: [WallTime, WallTime][]): Hours => Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, windows]));

const riyadh: ClinicSpec = {
  clinic: {
    slug: "nakheel-dental",
    nameEn: "Al Nakheel Dental Clinic",
    nameAr: "عيادة النخيل لطب الأسنان",
    addressEn: "King Fahd Road, Al Olaya, Riyadh",
    addressAr: "طريق الملك فهد، حي العليا، الرياض",
    phone: "+966112345678",
    timeZone: "Asia/Riyadh",
    country: "SA",
    currency: "SAR",
    slotIntervalMinutes: 15,
    minNoticeMinutes: 60,
    maxAdvanceDays: 30,
  },
  staff: [
    { email: "owner@nakheel.example", name: "Reem Al-Dosari", role: "owner" },
    { email: "reception@nakheel.example", name: "Majed Al-Otaibi", role: "staff" },
  ],
  services: [
    { key: "consult", nameEn: "Consultation", nameAr: "استشارة", durationMinutes: 20, bufferMinutes: 10, price: 150 },
    { key: "clean", nameEn: "Scaling and polishing", nameAr: "تنظيف الأسنان وتلميعها", durationMinutes: 45, bufferMinutes: 15, price: 350 },
    { key: "filling", nameEn: "Filling", nameAr: "حشوة", durationMinutes: 60, bufferMinutes: 15, price: 450 },
    { key: "braces", nameEn: "Braces adjustment", nameAr: "متابعة التقويم", durationMinutes: 30, bufferMinutes: 10, price: 300 },
  ],
  practitioners: [
    {
      key: "sara",
      nameEn: "Dr. Sara Al-Qahtani",
      nameAr: "د. سارة القحطاني",
      titleEn: "General dentist",
      titleAr: "طبيبة أسنان عامة",
      services: ["consult", "clean", "filling"],
      hours: sunToThu([["09:00", "13:00"], ["16:00", "21:00"]]),
    },
    {
      key: "faisal",
      nameEn: "Dr. Faisal Al-Harbi",
      nameAr: "د. فيصل الحربي",
      titleEn: "Orthodontist",
      titleAr: "أخصائي تقويم الأسنان",
      services: ["consult", "braces"],
      hours: { ...sunToThu([["16:00", "22:00"]]), 6: [["10:00", "14:00"]] },
    },
    {
      key: "huda",
      nameEn: "Huda Al-Shehri",
      nameAr: "هدى الشهري",
      titleEn: "Dental hygienist",
      titleAr: "أخصائية صحة الفم والأسنان",
      services: ["clean"],
      hours: { ...sunToThu([["09:00", "15:00"]]), 6: [["10:00", "14:00"]] },
    },
  ],
  bookings: [
    [0, "09:30", "sara", "consult", "نورة العتيبي", "+966501234567"],
    [0, "10:15", "sara", "filling", "Khalid Al-Mutairi", "+966552345678"],
    [0, "09:00", "huda", "clean", "ريم الزهراني", "+966533456789"],
    [0, "11:00", "huda", "clean", "عبدالله السبيعي", "+966544567890"],
    [0, "16:30", "faisal", "braces", "لمى الغامدي", "+966565678901"],
    [0, "17:15", "faisal", "braces", "Omar Siddiqui", "+966576789012"],
    [0, "17:00", "sara", "clean", "فهد الشمري", "+966587890123"],
    [1, "09:00", "sara", "consult", "منيرة القحطاني", "+966598901234"],
    [1, "10:00", "huda", "clean", "Aisha Rahman", "+966501112233"],
    [1, "18:00", "faisal", "consult", "سلطان العنزي", "+966502223344"],
    [2, "16:00", "sara", "filling", "هيا البقمي", "+966503334455"],
  ],
  closures: [{ inDays: 9, days: 1, reason: "Staff training day" }, { inDays: 4, days: 2, reason: "Conference", practitioner: "faisal" }],
};

const toronto: ClinicSpec = {
  clinic: {
    slug: "maple-physio",
    nameEn: "Maple Family Physiotherapy",
    nameAr: "مابل للعلاج الطبيعي",
    addressEn: "412 Danforth Ave, Toronto, ON",
    addressAr: "412 شارع دانفورث، تورونتو، أونتاريو",
    phone: "+14165550142",
    timeZone: "America/Toronto",
    country: "CA",
    currency: "CAD",
    slotIntervalMinutes: 30,
    minNoticeMinutes: 120,
    maxAdvanceDays: 45,
  },
  staff: [{ email: "owner@maple.example", name: "Claire Bouchard", role: "owner" }],
  services: [
    { key: "assess", nameEn: "Initial assessment", nameAr: "تقييم أولي", durationMinutes: 60, bufferMinutes: 15, price: 130 },
    { key: "followup", nameEn: "Follow-up treatment", nameAr: "جلسة متابعة", durationMinutes: 30, bufferMinutes: 10, price: 95 },
    { key: "massage", nameEn: "Massage therapy", nameAr: "علاج بالتدليك", durationMinutes: 45, bufferMinutes: 15, price: 110 },
  ],
  practitioners: [
    {
      key: "emily",
      nameEn: "Emily Tremblay",
      nameAr: "إميلي ترومبلي",
      titleEn: "Physiotherapist",
      titleAr: "أخصائية علاج طبيعي",
      services: ["assess", "followup"],
      hours: { ...monToFri([["08:00", "16:00"]]), 6: [["09:00", "13:00"]] },
    },
    {
      key: "daniel",
      nameEn: "Daniel Okafor",
      nameAr: "دانيال أوكافور",
      titleEn: "Registered massage therapist",
      titleAr: "معالج تدليك مرخّص",
      services: ["massage", "followup"],
      hours: { 1: [["08:00", "16:00"]], 2: [["12:00", "20:00"]], 3: [["08:00", "16:00"]], 4: [["12:00", "20:00"]], 5: [["08:00", "14:00"]] },
    },
  ],
  bookings: [
    [0, "09:00", "emily", "assess", "Priya Natarajan", "+14165550101"],
    [0, "10:30", "emily", "followup", "Marc Gagnon", "+16475550188"],
    [0, "13:00", "daniel", "massage", "Yusuf Haddad", "+14375550123"],
    [1, "08:00", "emily", "followup", "Sophie Martin", "+14165550177"],
    [1, "14:00", "daniel", "massage", "Liam O'Brien", "+16475550110"],
  ],
  closures: [{ inDays: 6, days: 1, reason: "Statutory holiday" }],
};

async function seedClinic(spec: ClinicSpec, passwordHash: string, now: Date) {
  const [clinic] = await db().insert(clinics).values(spec.clinic).returning();
  const tz = clinic!.timeZone;

  await db()
    .insert(staff)
    .values(spec.staff.map((s) => ({ ...s, clinicId: clinic!.id, passwordHash })));

  const serviceIds = new Map<string, typeof services.$inferSelect>();
  for (const { key, price, ...s } of spec.services) {
    const [row] = await db()
      .insert(services)
      .values({ ...s, clinicId: clinic!.id, priceMinor: toMinor(price, clinic!.currency)! })
      .returning();
    serviceIds.set(key, row!);
  }

  const people = new Map<string, { id: string; hours: Hours }>();
  for (const p of spec.practitioners) {
    const [row] = await db()
      .insert(practitioners)
      .values({ clinicId: clinic!.id, nameEn: p.nameEn, nameAr: p.nameAr, titleEn: p.titleEn, titleAr: p.titleAr })
      .returning();
    people.set(p.key, { id: row!.id, hours: p.hours });
    await db()
      .insert(practitionerServices)
      .values(p.services.map((k) => ({ clinicId: clinic!.id, practitionerId: row!.id, serviceId: serviceIds.get(k)!.id })));
    const windows = Object.entries(p.hours).flatMap(([weekday, list]) =>
      list.map(([start, end]) => ({ clinicId: clinic!.id, practitionerId: row!.id, weekday: Number(weekday), startTime: start, endTime: end })),
    );
    await db().insert(workingHours).values(windows);
  }

  const today = todayIn(tz, now);
  for (const c of spec.closures) {
    await db()
      .insert(timeOff)
      .values({
        clinicId: clinic!.id,
        practitionerId: c.practitioner ? people.get(c.practitioner)!.id : null,
        startsAt: zonedToInstant(addDays(today, c.inDays), "00:00", tz),
        endsAt: zonedToInstant(addDays(today, c.inDays + c.days), "00:00", tz),
        reason: c.reason,
      });
  }

  // Seed bookings go through the availability engine so they land on real
  // slots; any that fall on a day off (today might be a Friday) are skipped.
  let booked = 0;
  const occupied = new Map<string, { start: Date; end: Date }[]>();
  for (const [offset, time, who, what, patientName, patientPhone] of spec.bookings) {
    const date = addDays(today, offset);
    const person = people.get(who)!;
    const service = serviceIds.get(what)!;
    const start = zonedToInstant(date, time, tz);
    const taken = occupied.get(who) ?? [];
    const [day] = availableSlots(
      { timeZone: tz, slotIntervalMinutes: 15, minNoticeMinutes: 0, maxAdvanceDays: 60 },
      {
        from: date,
        to: date,
        now: zonedToInstant(date, "00:00", tz),
        durationMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
        workingHours: Object.entries(person.hours).flatMap(([weekday, list]) =>
          list.map(([s, e]) => ({ weekday: Number(weekday), start: s, end: e })),
        ),
        timeOff: [],
        occupied: taken,
      },
    );
    if (!day?.slots.some((s) => s.start.getTime() === start.getTime())) continue;

    const endsAt = addMinutes(start, service.durationMinutes);
    const heldUntil = addMinutes(endsAt, service.bufferMinutes);
    await db()
      .insert(appointments)
      .values({
        clinicId: clinic!.id,
        practitionerId: person.id,
        serviceId: service.id,
        reference: newReference(),
        startsAt: start,
        endsAt,
        heldUntil,
        patientName,
        patientPhone,
        patientEmail: null,
        locale: /[\u0600-\u06FF]/.test(patientName) ? "ar" : "en",
        requestId: randomUUID(),
        createdAt: addMinutes(now, -60 * 24),
      });
    occupied.set(who, [...taken, { start, end: heldUntil }]);
    booked++;
  }

  console.log(`seeded ${clinic!.slug}: ${spec.practitioners.length} practitioners, ${booked} appointments`);
}

const now = new Date();
const passwordHash = await hashPassword(DEMO_PASSWORD);
try {
  await db().execute(sql`
    truncate table appointments, time_off, working_hours, practitioner_services,
      services, practitioners, sessions, staff, clinics restart identity cascade
  `);
  await seedClinic(riyadh, passwordHash, now);
  await seedClinic(toronto, passwordHash, now);
  console.log(`demo staff password: ${DEMO_PASSWORD}`);
} finally {
  await closeDb();
}
