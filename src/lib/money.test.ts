import { describe, expect, it } from "vitest";
import { fromMinor, minorDigits, toMinor } from "./money";

describe("money", () => {
  it("takes minor digits from ICU", () => {
    expect(minorDigits("SAR")).toBe(2);
    expect(minorDigits("CAD")).toBe(2);
    expect(minorDigits("KWD")).toBe(3);
    expect(minorDigits("JPY")).toBe(0);
  });

  it("converts to minor units without floating point drift", () => {
    expect(toMinor(150, "SAR")).toBe(15000);
    expect(toMinor(0.29, "CAD")).toBe(29);
    expect(toMinor(19.99, "CAD")).toBe(1999);
    expect(toMinor(1.234, "KWD")).toBe(1234);
    expect(toMinor(0, "SAR")).toBe(0);
  });

  it("rejects more decimals than the currency has", () => {
    expect(toMinor(10.005, "SAR")).toBeNull();
    expect(toMinor(1.5, "JPY")).toBeNull();
  });

  it("round-trips", () => {
    expect(fromMinor(toMinor(95.5, "CAD")!, "CAD")).toBe(95.5);
    expect(fromMinor(1234, "KWD")).toBe(1.234);
  });
});
