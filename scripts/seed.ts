/*
 * Demo data: two fictional clinics, one in Riyadh and one in Toronto, with
 * staff, prices, schedules, time off and about five weeks of appointments
 * around today, so the booking page and the staff calendar look like a
 * working week rather than an empty install. Names are invented; phone
 * numbers come from ranges that are not assigned to subscribers (Saudi
 * +966 52, North American 555-01xx) and emails use example.com.
 *
 * Wipes the target database first; refuses to run in production.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { isBookable, type BookingRules, type Interval, type WorkingWindow } from "@/lib/availability";
import { toMinor } from "@/lib/money";
import { newReference } from "@/lib/reference";
import { addDays, addMinutes, minutesToWallTime, todayIn, wallTimeToMinutes, weekdayOf, zonedToInstant, type WallTime } from "@/lib/time";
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
const HISTORY_DAYS = 14;
const FUTURE_DAYS = 21;

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("refusing to seed with NODE_ENV=production (pass --force if you really mean it)");
  process.exit(1);
}

type Hours = Record<number, [WallTime, WallTime][]>;
/** [Arabic, Latin] so a generated patient can get a plausible email address. */
type NamePart = [string, string];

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
  closures: { inDays: number; days: number; reason: string; practitioner?: string }[];
  patients: { first: NamePart[]; family: NamePart[]; /** Names written in Latin script, used as-is. */ latin: string[]; latinShare: number };
  phone: (random: () => number) => string;
}

const days = (list: number[], windows: [WallTime, WallTime][]): Hours => Object.fromEntries(list.map((d) => [d, windows]));
const digits = (random: () => number, n: number) => Array.from({ length: n }, () => Math.floor(random() * 10)).join("");
const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

/** mulberry32: tiny and deterministic, so a reseed gives the same week shape. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const riyadh: ClinicSpec = {
  clinic: {
    slug: "bustan-dental",
    nameEn: "Bustan Al-Sidra Dental Clinic",
    nameAr: "عيادة بستان السدرة لطب الأسنان",
    addressEn: "Prince Turki bin Abdulaziz Al Awwal Rd, Hittin, Riyadh",
    addressAr: "طريق الأمير تركي بن عبدالعزيز الأول، حي حطين، الرياض",
    phone: "+966524187730",
    timeZone: "Asia/Riyadh",
    country: "SA",
    currency: "SAR",
    slotIntervalMinutes: 15,
    minNoticeMinutes: 60,
    maxAdvanceDays: 30,
  },
  staff: [
    { email: "owner@bustan-dental.example", name: "Reem Al-Dosari", role: "owner" },
    { email: "reception@bustan-dental.example", name: "Majed Al-Otaibi", role: "staff" },
  ],
  services: [
    { key: "consult", nameEn: "Consultation", nameAr: "استشارة", durationMinutes: 20, bufferMinutes: 10, price: 150 },
    { key: "clean", nameEn: "Scaling and polishing", nameAr: "تنظيف الأسنان وتلميعها", durationMinutes: 45, bufferMinutes: 15, price: 350 },
    { key: "filling", nameEn: "Composite filling", nameAr: "حشوة تجميلية", durationMinutes: 60, bufferMinutes: 15, price: 450 },
    { key: "whitening", nameEn: "Teeth whitening", nameAr: "تبييض الأسنان", durationMinutes: 75, bufferMinutes: 15, price: 1200 },
    { key: "braces", nameEn: "Braces adjustment", nameAr: "متابعة التقويم", durationMinutes: 30, bufferMinutes: 10, price: 300 },
    { key: "kids", nameEn: "Children's check-up", nameAr: "فحص أسنان الأطفال", durationMinutes: 30, bufferMinutes: 10, price: 200 },
  ],
  practitioners: [
    {
      key: "sara",
      nameEn: "Dr. Sara Al-Qahtani",
      nameAr: "د. سارة القحطاني",
      titleEn: "General dentist",
      titleAr: "طبيبة أسنان عامة",
      services: ["consult", "clean", "filling", "whitening"],
      // The split shift most Riyadh clinics keep: morning, a long midday break, evening.
      hours: days([0, 1, 2, 3, 4], [["09:00", "13:00"], ["16:00", "21:00"]]),
    },
    {
      key: "faisal",
      nameEn: "Dr. Faisal Al-Harbi",
      nameAr: "د. فيصل الحربي",
      titleEn: "Orthodontist",
      titleAr: "أخصائي تقويم الأسنان",
      services: ["consult", "braces"],
      hours: { ...days([0, 1, 2, 3, 4], [["16:00", "22:00"]]), 6: [["10:00", "14:00"]] },
    },
    {
      key: "nouf",
      nameEn: "Dr. Nouf Al-Mutlaq",
      nameAr: "د. نوف المطلق",
      titleEn: "Paediatric dentist",
      titleAr: "طبيبة أسنان أطفال",
      services: ["consult", "kids"],
      hours: { ...days([0, 2, 3], [["16:00", "21:00"]]), 6: [["10:00", "14:00"]] },
    },
    {
      key: "huda",
      nameEn: "Huda Al-Shehri",
      nameAr: "هدى الشهري",
      titleEn: "Dental hygienist",
      titleAr: "أخصائية صحة الفم والأسنان",
      services: ["clean"],
      hours: { ...days([0, 1, 2, 3, 4], [["09:00", "15:00"]]), 6: [["10:00", "14:00"]] },
    },
  ],
  closures: [
    { inDays: 9, days: 1, reason: "يوم تدريب للفريق" },
    { inDays: 4, days: 2, reason: "Orthodontics conference, Jeddah", practitioner: "faisal" },
  ],
  patients: {
    first: [
      ["نورة", "noura"], ["خالد", "khalid"], ["ريم", "reem"], ["عبدالله", "abdullah"], ["لمى", "lama"], ["فهد", "fahad"],
      ["منيرة", "munira"], ["سلطان", "sultan"], ["هيا", "haya"], ["جواهر", "jawaher"], ["تركي", "turki"], ["أمل", "amal"],
      ["بندر", "bandar"], ["سارة", "sarah"], ["يوسف", "yousef"], ["دانة", "dana"], ["محمد", "mohammed"], ["رهف", "rahaf"],
      ["نايف", "naif"], ["شهد", "shahad"], ["عبدالعزيز", "abdulaziz"], ["العنود", "alanoud"], ["راكان", "rakan"], ["وعد", "waad"],
      ["ريان", "rayan"], ["غادة", "ghada"], ["مشاعل", "mashael"], ["سعود", "saud"], ["حصة", "hessa"], ["ليان", "layan"],
    ],
    family: [
      ["العتيبي", "alotaibi"], ["المطيري", "almutairi"], ["الزهراني", "alzahrani"], ["السبيعي", "alsubaie"], ["الغامدي", "alghamdi"],
      ["الشمري", "alshammari"], ["العنزي", "alenazi"], ["البقمي", "albuqami"], ["العمري", "alomari"], ["الشهراني", "alshahrani"],
      ["الرشيد", "alrasheed"], ["المالكي", "almalki"], ["الجهني", "aljuhani"], ["السهلي", "alsahli"], ["العسيري", "alasiri"],
      ["الخالدي", "alkhalidi"], ["القرني", "alqarni"], ["الحارثي", "alharthi"], ["اليامي", "alyami"], ["التميمي", "altamimi"],
    ],
    latin: [
      "Omar Siddiqui", "Aisha Rahman", "Grace Mendoza", "Rahul Menon", "Fatima Benali", "Maria Santos", "James Whitfield",
      "Hira Qureshi", "Ahmed Fathy", "Joseph Mathew", "Sana Malik", "Daniel Reyes", "Bilal Chaudhry", "Leila Haddad",
    ],
    latinShare: 0.15,
  },
  phone: (random) => `+96652${digits(random, 7)}`,
};

const toronto: ClinicSpec = {
  clinic: {
    slug: "larchmere-physio",
    nameEn: "Larchmere Physiotherapy & Massage",
    nameAr: "لارشمير للعلاج الطبيعي والتدليك",
    addressEn: "1187 Bloor St W, Toronto, ON",
    addressAr: "1187 شارع بلور الغربي، تورونتو، أونتاريو",
    phone: "+14165550142",
    timeZone: "America/Toronto",
    country: "CA",
    currency: "CAD",
    slotIntervalMinutes: 30,
    minNoticeMinutes: 120,
    maxAdvanceDays: 45,
  },
  staff: [
    { email: "owner@larchmere-physio.example", name: "Claire Bouchard", role: "owner" },
    { email: "frontdesk@larchmere-physio.example", name: "Jasmine Osei", role: "staff" },
  ],
  services: [
    { key: "assess", nameEn: "Initial assessment", nameAr: "تقييم أولي", durationMinutes: 60, bufferMinutes: 15, price: 130 },
    { key: "followup", nameEn: "Follow-up treatment", nameAr: "جلسة متابعة", durationMinutes: 30, bufferMinutes: 10, price: 95 },
    { key: "acupuncture", nameEn: "Acupuncture", nameAr: "الوخز بالإبر", durationMinutes: 45, bufferMinutes: 15, price: 90 },
    { key: "massage", nameEn: "Registered massage therapy", nameAr: "علاج بالتدليك", durationMinutes: 60, bufferMinutes: 15, price: 125 },
  ],
  practitioners: [
    {
      key: "emily",
      nameEn: "Emily Tremblay",
      nameAr: "إميلي ترومبلي",
      titleEn: "Physiotherapist",
      titleAr: "أخصائية علاج طبيعي",
      services: ["assess", "followup", "acupuncture"],
      hours: { ...days([1, 2, 3, 4, 5], [["08:00", "16:00"]]), 6: [["09:00", "13:00"]] },
    },
    {
      key: "arjun",
      nameEn: "Arjun Mehta",
      nameAr: "أرجون ميهتا",
      titleEn: "Physiotherapist",
      titleAr: "أخصائي علاج طبيعي",
      services: ["assess", "followup"],
      hours: { ...days([1, 3, 5], [["12:00", "20:00"]]), ...days([2, 4], [["08:00", "16:00"]]) },
    },
    {
      key: "daniel",
      nameEn: "Daniel Okafor",
      nameAr: "دانيال أوكافور",
      titleEn: "Registered massage therapist",
      titleAr: "معالج تدليك مرخّص",
      services: ["massage"],
      hours: { 1: [["08:00", "16:00"]], 2: [["12:00", "20:00"]], 3: [["08:00", "16:00"]], 4: [["12:00", "20:00"]], 5: [["08:00", "14:00"]] },
    },
  ],
  closures: [
    { inDays: 8, days: 1, reason: "Team in-service day" },
    { inDays: 12, days: 3, reason: "Vacation", practitioner: "emily" },
  ],
  patients: {
    // Toronto's Arabic-speaking patients, who book in Arabic.
    first: [["يوسف", "yousef"], ["ليلى", "layla"], ["سمير", "samir"], ["رنا", "rana"], ["كريم", "karim"], ["هالة", "hala"]],
    family: [["حداد", "haddad"], ["منصور", "mansour"], ["خوري", "khoury"], ["عيسى", "issa"], ["نصار", "nassar"]],
    latin: [
      "Priya Natarajan", "Marc Gagnon", "Sophie Martin", "Liam O'Brien", "Mei Lin Chen", "Amara Okonkwo", "Ethan Clarke",
      "Chloé Pelletier", "Hannah Goldberg", "Raj Patel", "Nadia Rahimi", "Lucas Silva", "Olivia Wright", "Kofi Mensah",
      "Isabelle Roy", "Ana Ribeiro", "Jordan Fraser", "Emma Nguyen", "Noah Campbell", "Fatemeh Karimi", "Mateo Alvarez",
      "Grace Park", "Owen MacDonald", "Tomasz Kowalski", "Zoe Thompson", "Sanjay Iyer", "Leah Friedman", "Gabriel Lévesque",
    ],
    latinShare: 0.9,
  },
  phone: (random) => `+1${pick(random, ["416", "647", "437"])}55501${digits(random, 2)}`,
};

function patient(spec: ClinicSpec, random: () => number) {
  const { first, family, latin, latinShare } = spec.patients;
  if (random() < latinShare) {
    const name = pick(random, latin);
    const email = random() < 0.6 ? `${name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").replace(/ /g, ".")}@example.com` : null;
    return { name, email, locale: "en" as const };
  }
  const [firstAr, firstLatin] = pick(random, first);
  const [familyAr, familyLatin] = pick(random, family);
  const email = random() < 0.4 ? `${firstLatin}.${familyLatin}@example.com` : null;
  return { name: `${firstAr} ${familyAr}`, email, locale: "ar" as const };
}

/**
 * Chance of booking at each free slot step. Around 0.35 leaves a diary about
 * two-thirds full, which is where the recent past sits; further out it thins
 * the way a real calendar does.
 */
const occupancy = (offset: number) => (offset <= 0 ? 0.35 : Math.max(0.05, 0.32 - offset * 0.015));

async function seedClinic(spec: ClinicSpec, passwordHash: string, now: Date, random: () => number) {
  const [clinic] = await db().insert(clinics).values(spec.clinic).returning();
  const { id: clinicId, timeZone: tz, currency, slotIntervalMinutes: interval } = clinic!;

  await db()
    .insert(staff)
    .values(spec.staff.map((s) => ({ ...s, clinicId, passwordHash })));

  const serviceByKey = new Map<string, typeof services.$inferSelect>();
  for (const { key, price, ...s } of spec.services) {
    const [row] = await db()
      .insert(services)
      .values({ ...s, clinicId, priceMinor: toMinor(price, currency)! })
      .returning();
    serviceByKey.set(key, row!);
  }

  const today = todayIn(tz, now);
  const closures = spec.closures.map((c) => ({
    practitioner: c.practitioner,
    reason: c.reason,
    start: zonedToInstant(addDays(today, c.inDays), "00:00", tz),
    end: zonedToInstant(addDays(today, c.inDays + c.days), "00:00", tz),
  }));

  // Seed bookings go through the availability engine, so every one lands on
  // a slot the public page would have offered: inside working hours, clear
  // of time off, buffers respected.
  const rules: BookingRules = { timeZone: tz, slotIntervalMinutes: interval, minNoticeMinutes: 0, maxAdvanceDays: HISTORY_DAYS + FUTURE_DAYS + 1 };
  const since = zonedToInstant(addDays(today, -HISTORY_DAYS), "00:00", tz);
  const rows: (typeof appointments.$inferInsert)[] = [];

  for (const p of spec.practitioners) {
    const [row] = await db()
      .insert(practitioners)
      .values({ clinicId, nameEn: p.nameEn, nameAr: p.nameAr, titleEn: p.titleEn, titleAr: p.titleAr })
      .returning();
    const practitionerId = row!.id;
    await db()
      .insert(practitionerServices)
      .values(p.services.map((k) => ({ clinicId, practitionerId, serviceId: serviceByKey.get(k)!.id })));
    const windows: WorkingWindow[] = Object.entries(p.hours).flatMap(([weekday, list]) =>
      list.map(([start, end]) => ({ weekday: Number(weekday), start, end })),
    );
    await db()
      .insert(workingHours)
      .values(windows.map((w) => ({ clinicId, practitionerId, weekday: w.weekday, startTime: w.start, endTime: w.end })));

    const away: Interval[] = closures.filter((c) => !c.practitioner || c.practitioner === p.key);
    const occupied: Interval[] = [];
    for (let offset = -HISTORY_DAYS; offset <= FUTURE_DAYS; offset++) {
      const date = addDays(today, offset);
      for (const w of windows.filter((w) => w.weekday === weekdayOf(date))) {
        for (let minute = wallTimeToMinutes(w.start); minute < wallTimeToMinutes(w.end); ) {
          const service = serviceByKey.get(pick(random, p.services))!;
          const start = zonedToInstant(date, minutesToWallTime(minute), tz);
          const query = {
            now: since,
            durationMinutes: service.durationMinutes,
            bufferMinutes: service.bufferMinutes,
            workingHours: windows,
            timeOff: away,
            occupied,
          };
          if (random() >= occupancy(offset) || !isBookable(rules, query, start)) {
            minute += interval;
            continue;
          }
          const endsAt = addMinutes(start, service.durationMinutes);
          const heldUntil = addMinutes(endsAt, service.bufferMinutes);
          occupied.push({ start, end: heldUntil });
          const who = patient(spec, random);
          const createdAt = new Date(
            Math.min(start.getTime() - (1 + random() * 20) * 86_400_000, now.getTime() - (1 + random() * 48) * 3_600_000),
          );
          // A few patients cancel, some time between booking and the visit.
          const cancelled = random() < 0.06;
          // Earlier days have been marked up by the front desk; today's are still open.
          const attendance = offset < 0 ? (random() < 0.07 ? "no_show" : "completed") : "booked";
          const cancelledAt = new Date(createdAt.getTime() + random() * (Math.min(start.getTime(), now.getTime()) - createdAt.getTime()));
          rows.push({
            clinicId,
            practitionerId,
            serviceId: service.id,
            reference: newReference(),
            status: cancelled ? "cancelled" : attendance,
            cancelledAt: cancelled ? cancelledAt : null,
            startsAt: start,
            endsAt,
            heldUntil,
            patientName: who.name,
            patientPhone: spec.phone(random),
            patientEmail: who.email,
            locale: who.locale,
            requestId: randomUUID(),
            createdAt,
          });
          minute += Math.ceil((service.durationMinutes + service.bufferMinutes) / interval) * interval;
        }
      }
    }
    for (const c of closures.filter((c) => c.practitioner === p.key)) {
      await db().insert(timeOff).values({ clinicId, practitionerId, startsAt: c.start, endsAt: c.end, reason: c.reason });
    }
  }
  for (const c of closures.filter((c) => !c.practitioner)) {
    await db().insert(timeOff).values({ clinicId, practitionerId: null, startsAt: c.start, endsAt: c.end, reason: c.reason });
  }

  await db().insert(appointments).values(rows);
  const upcoming = rows.filter((r) => r.status === "booked" && r.startsAt >= now).length;
  console.log(`seeded ${clinic!.slug}: ${spec.practitioners.length} practitioners, ${rows.length} appointments (${upcoming} upcoming)`);
}

const now = new Date();
const passwordHash = await hashPassword(DEMO_PASSWORD);
try {
  await db().execute(sql`
    truncate table appointments, time_off, working_hours, practitioner_services,
      services, practitioners, audit_log, sessions, staff, clinics, rate_limits restart identity cascade
  `);
  await seedClinic(riyadh, passwordHash, now, seeded(2026));
  await seedClinic(toronto, passwordHash, now, seeded(416));
  console.log(`demo staff password: ${DEMO_PASSWORD}`);
} finally {
  await closeDb();
}
