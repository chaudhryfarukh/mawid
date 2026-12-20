import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Patients have no accounts, so the link in their confirmation is the only
 * credential for cancelling. The token is the appointment id plus an HMAC of
 * it, bound to a purpose string so a signature minted for one use can't be
 * replayed for another. Nothing is stored server-side; rotating APP_SECRET
 * invalidates every outstanding link.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function mac(purpose: string, id: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(`${purpose}:${id}`).digest();
}

export function signAppointmentToken(appointmentId: string, secret: string): string {
  return `${appointmentId}.${mac("appointment", appointmentId, secret).toString("base64url")}`;
}

/** Returns the appointment id if the token is authentic, otherwise null. */
export function verifyAppointmentToken(token: string, secret: string): string | null {
  const dot = token.indexOf(".");
  if (dot < 0) return null;
  const id = token.slice(0, dot);
  if (!UUID.test(id)) return null;

  const given = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = mac("appointment", id, secret);
  if (given.length !== expected.length) return null;
  return timingSafeEqual(given, expected) ? id : null;
}
