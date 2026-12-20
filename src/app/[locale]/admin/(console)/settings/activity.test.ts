import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import type { AuditEntry } from "@/server/audit";
import { describeActivity } from "./activity";

const en = messages("en");
const ar = messages("ar");
const tz = "Asia/Riyadh";

describe("describeActivity", () => {
  it("shows moves in clinic time", () => {
    const entry: AuditEntry = {
      action: "appointment.rescheduled",
      details: { reference: "K7Q2XM", from: "2030-01-06T07:00:00.000Z", to: "2030-01-07T08:30:00.000Z" },
    };
    const text = describeActivity(entry, en, "en", tz).summary;
    expect(text).toMatch(/^Moved appointment K7Q2XM from /);
    expect(text).toContain("10:00");
    expect(text).toContain("11:30");
  });

  it("uses the name in the page's language", () => {
    const entry: AuditEntry = { action: "service.created", details: { name: { en: "Cleaning", ar: "تنظيف" } } };
    expect(describeActivity(entry, en, "en", tz).summary).toBe("Added the service Cleaning");
    expect(describeActivity(entry, ar, "ar", tz).summary).toBe("إضافة خدمة: تنظيف");
  });

  it("names the whole clinic when time off has no practitioner", () => {
    const entry: AuditEntry = {
      action: "time_off.removed",
      details: { practitioner: null, from: "2030-01-06T05:00:00.000Z", to: "2030-01-06T14:00:00.000Z", reason: "" },
    };
    expect(describeActivity(entry, en, "en", tz).summary).toMatch(/^Removed time off for the whole clinic, /);
  });

  it("translates attendance states", () => {
    const entry: AuditEntry = { action: "appointment.status_changed", details: { reference: "K7Q2XM", status: "no_show" } };
    expect(describeActivity(entry, en, "en", tz).summary).toBe("Set appointment K7Q2XM to No-show");
    expect(describeActivity(entry, ar, "ar", tz).summary).toBe("تغيير حالة الموعد K7Q2XM إلى: لم يحضر");
  });

  it("lists the new booking rules with localized digits", () => {
    const entry: AuditEntry = {
      action: "booking_rules.updated",
      details: { slotIntervalMinutes: 15, minNoticeMinutes: 120, maxAdvanceDays: 30 },
    };
    expect(describeActivity(entry, en, "en", tz)).toEqual({
      summary: "Changed booking rules",
      notes: ["Minutes between offered start times: 15", "Minimum notice (minutes): 120", "Booking horizon (days): 30"],
    });
    expect(describeActivity(entry, ar, "ar", tz).notes[1]).toContain("١٢٠");
  });

  it("gives the exported days with their year", () => {
    const entry: AuditEntry = { action: "appointments.exported", details: { from: "2030-01-01", to: "2030-01-31", count: 212 } };
    expect(describeActivity(entry, en, "en", tz).summary).toBe("Exported appointments for January 1\u2009\u2013\u200931, 2030 (212)");
  });

  it("falls back to the raw action for entries it doesn't know", () => {
    const entry = { action: "staff.invited", details: {} } as unknown as AuditEntry;
    expect(describeActivity(entry, en, "en", tz).summary).toBe("staff.invited");
  });
});
