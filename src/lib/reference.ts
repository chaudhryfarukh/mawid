import { randomInt } from "node:crypto";

// Crockford's base32 without I, L, O and U: easy to read out over the phone.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A short human-friendly booking reference such as "K7Q2XM". Unique per clinic in the database. */
export function newReference(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
