import "server-only";
import { signAppointmentToken } from "@/lib/tokens";
import { findAppointment } from "../booking";
import { env } from "../env";
import { log } from "../log";
import type { Clinic } from "../schema";
import { mailer as defaultMailer, type Mailer } from "./mailer";
import { confirmationEmail, confirmationInvite, type Confirmation } from "./templates";

/**
 * Emails the patient about a new or moved appointment, if they left an
 * address. Runs after the response has gone out, so it logs failures rather
 * than throwing: the booking already succeeded and the manage page shows it.
 * There is no retry; a lost email is lost.
 */
export async function sendConfirmation(
  clinic: Clinic,
  appointmentId: string,
  kind: Confirmation["kind"],
  { mailer = defaultMailer(), now = new Date() }: { mailer?: Mailer; now?: Date } = {},
): Promise<void> {
  const row = await findAppointment(clinic.id, appointmentId);
  if (!row?.appointment.patientEmail || row.appointment.status !== "booked") return;

  const { appointment: a, service, practitioner } = row;
  const { APP_URL, APP_SECRET, MAIL_FROM } = env();
  const locale = a.locale === "ar" ? "ar" : "en";
  const ar = locale === "ar";
  // Built from configuration, never from the request's Host header, which a
  // client controls and could point at a phishing site.
  const manageUrl = new URL(`/${locale}/c/${clinic.slug}/a/${signAppointmentToken(a.id, APP_SECRET)}`, APP_URL).toString();
  const clinicName = ar ? clinic.nameAr : clinic.nameEn;

  const confirmation: Confirmation = {
    kind,
    locale,
    patientName: a.patientName,
    clinic: {
      name: clinicName,
      address: ar ? clinic.addressAr : clinic.addressEn,
      phone: clinic.phone,
      timeZone: clinic.timeZone,
      currency: clinic.currency,
    },
    service: { name: ar ? service.nameAr : service.nameEn, durationMinutes: service.durationMinutes, priceMinor: service.priceMinor },
    practitionerName: ar ? practitioner.nameAr : practitioner.nameEn,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    reference: a.reference,
    manageUrl,
  };

  try {
    await mailer.send({
      from: { name: clinicName, address: MAIL_FROM },
      to: a.patientEmail!,
      ...confirmationEmail(confirmation),
      attachments: [
        {
          filename: "appointment.ics",
          contentType: "text/calendar; charset=utf-8; method=PUBLISH",
          content: confirmationInvite(confirmation, `${a.id}@${new URL(APP_URL).hostname}`, a.revision, now),
        },
      ],
      tag: a.reference,
    });
  } catch (err) {
    log.error("confirmation email failed", { reference: a.reference, kind, err });
  }
}
