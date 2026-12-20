import { describe, expect, it } from "vitest";
import { toE164 } from "./phone";

describe("toE164", () => {
  it.each([
    ["0501234567", "SA", "+966501234567"],
    ["00966 50 123 4567", "SA", "+966501234567"],
    ["+966-50-123-4567", "SA", "+966501234567"],
    ["٠٥٠١٢٣٤٥٦٧", "SA", "+966501234567"],
    ["۰۵۰۱۲۳۴۵۶۷", "SA", "+966501234567"],
    ["(416) 555-0123", "CA", "+14165550123"],
    ["+44 20 7946 0958", "CA", "+442079460958"],
  ] as const)("normalises %s (%s)", (input, country, expected) => {
    expect(toE164(input, country)).toBe(expected);
  });

  it.each([["12345"], ["050123"], ["not a number"], [""], ["+999 123 456"]])("rejects %s", (input) => {
    expect(toE164(input, "SA")).toBeNull();
  });
});
