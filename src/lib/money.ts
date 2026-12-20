/*
 * Prices are stored as integers in the currency's minor unit (halalas,
 * cents) so sums and comparisons never meet floating point. How many minor
 * digits a currency has comes from ICU rather than a hard-coded 2: KWD has
 * three, JPY none.
 */

export function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** Converts a major-unit amount typed by a person; null if it has more decimals than the currency allows. */
export function toMinor(amount: number, currency: string): number | null {
  const scaled = amount * 10 ** minorDigits(currency);
  const rounded = Math.round(scaled);
  // Allow for binary noise (0.29 * 100 = 28.999999999999996) but not real extra digits.
  return Math.abs(scaled - rounded) < 1e-6 ? rounded : null;
}

export function fromMinor(minor: number, currency: string): number {
  return minor / 10 ** minorDigits(currency);
}
