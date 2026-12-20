import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";

/**
 * Normalise a patient-typed phone number to E.164, or null if it is not a
 * dialable number. Local formats are read against the clinic's country, so a
 * Riyadh patient can type 05x... and a Toronto patient (416) 555-....
 * Arabic-Indic and Persian digits are accepted as-is.
 */
export function toE164(input: string, defaultCountry: CountryCode): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** "+966 52 418 7730" for display; stored numbers stay E.164 for tel: links. */
export function formatPhone(e164: string): string {
  return parsePhoneNumberFromString(e164)?.formatInternational() ?? e164;
}
