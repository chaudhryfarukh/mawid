import { describe, expect, it } from "vitest";
import { negotiateLocale } from "./config";
import { dayParts, fill, firstDayOfWeek, formatDay, formatDayRange, formatMinutes, formatPrice, formatTime, plural, weekdayName } from "./format";
import { ar } from "./messages/ar";
import { en } from "./messages/en";

const nineRiyadh = new Date("2026-01-04T06:00:00Z");

describe("formatting", () => {
  it("uses Arabic-Indic digits in Arabic and the clinic's zone in both", () => {
    expect(formatTime(nineRiyadh, "ar", "Asia/Riyadh")).toBe("٩:٠٠ ص");
    expect(formatTime(nineRiyadh, "en", "Asia/Riyadh")).toBe("9:00 AM");
    expect(formatTime(nineRiyadh, "en", "America/Toronto")).toBe("1:00 AM");
  });

  it("formats civil dates without drifting across zones", () => {
    expect(formatDay("2026-01-04", "en")).toBe("Sunday, January 4, 2026");
    expect(formatDay("2026-01-04", "ar")).toBe("الأحد، ٤ يناير ٢٠٢٦");
    expect(dayParts("2026-12-31", "en")).toEqual({ weekday: "Thu", day: "31", month: "Dec" });
  });

  it("collapses the shared parts of a week's date range", () => {
    // ICU puts thin spaces around the dash.
    expect(formatDayRange("2026-12-20", "2026-12-26", "en")).toBe("December 20\u2009–\u200926, 2026");
    expect(formatDayRange("2026-12-20", "2026-12-26", "ar")).toBe("٢٠–٢٦ ديسمبر ٢٠٢٦");
    expect(formatDayRange("2026-12-27", "2027-01-02", "en")).toBe("December 27, 2026\u2009–\u2009January 2, 2027");
  });

  it("stays on the Gregorian calendar in Arabic", () => {
    expect(formatDay("2026-03-20", "ar")).toContain("مارس");
  });

  it("starts the week where the clinic's country does", () => {
    expect(firstDayOfWeek("SA")).toBe(0);
    expect(firstDayOfWeek("GB")).toBe(1);
    expect(firstDayOfWeek("EG")).toBe(6);
  });

  it("names weekdays from Sunday", () => {
    expect(weekdayName(0, "en")).toBe("Sunday");
    expect(weekdayName(5, "ar")).toBe("الجمعة");
  });

  it("formats prices in the clinic's currency with local digits", () => {
    // Intl adds RLM marks and no-break spaces; normalise them to compare the text.
    const visible = (s: string) => s.replace(/\u200f/g, "").replace(/\u00a0/g, " ");
    expect(visible(formatPrice(15000, "SAR", "en"))).toBe("SAR 150");
    expect(visible(formatPrice(15000, "SAR", "ar"))).toBe("١٥٠ ر.س.");
    expect(formatPrice(9550, "CAD", "en")).toBe("$95.50");
    expect(visible(formatPrice(9550, "CAD", "ar"))).toBe("٩٥٫٥٠ CA$");
  });

  it("lets Intl pluralise units", () => {
    expect(formatMinutes(45, "en")).toBe("45 minutes");
    expect(formatMinutes(2, "ar")).toBe("دقيقتان");
  });
});

describe("plural", () => {
  it("covers all six Arabic plural categories", () => {
    const forms = ar.schedule.appointments;
    expect(plural(forms, 0, "ar")).toBe("لا مواعيد");
    expect(plural(forms, 1, "ar")).toBe("موعد واحد");
    expect(plural(forms, 2, "ar")).toBe("موعدان");
    expect(plural(forms, 3, "ar")).toBe("٣ مواعيد");
    expect(plural(forms, 11, "ar")).toBe("١١ موعدًا");
    expect(plural(forms, 100, "ar")).toBe("١٠٠ موعد");
  });

  it("falls back to other where English has no zero form", () => {
    expect(plural(en.booking.freeTimes, 0, "en")).toBe("No free times");
    expect(plural(en.booking.freeTimes, 1, "en")).toBe("1 free time");
    expect(plural(en.booking.freeTimes, 12, "en")).toBe("12 free times");
  });
});

describe("helpers", () => {
  it("fills placeholders and leaves unknown ones alone", () => {
    expect(fill("Book at {clinic} {x}", { clinic: "Maple" })).toBe("Book at Maple {x}");
  });

  it("negotiates Accept-Language with q-values", () => {
    expect(negotiateLocale("ar-SA,ar;q=0.9,en;q=0.8")).toBe("ar");
    expect(negotiateLocale("fr-CA,en;q=0.5,ar;q=0.9")).toBe("ar");
    expect(negotiateLocale("fr,de")).toBe("en");
    expect(negotiateLocale(null)).toBe("en");
    expect(negotiateLocale("ar;q=0")).toBe("en");
  });
});
