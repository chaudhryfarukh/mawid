import nodemailer from "nodemailer";
import { describe, expect, it } from "vitest";
import { ConsoleMailer, SmtpMailer, type Message } from "./mailer";

const message: Message = {
  from: { name: "عيادة بستان السدرة", address: "bookings@mawid.example" },
  to: "noura@example.com",
  subject: "تأكيد الحجز: استشارة",
  text: "مرحبًا نورة،\nhttps://mawid.example/ar/c/bustan-dental/a/secret-token",
  html: "<p>مرحبًا نورة،</p>",
  attachments: [{ filename: "appointment.ics", contentType: "text/calendar; charset=utf-8; method=PUBLISH", content: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" }],
  tag: "K7Q2XM",
};

/** A header's value with folding undone and RFC 2047 encoded words decoded. */
function header(raw: string, name: string): string | undefined {
  const head = raw.split("\n\n")[0]!.replace(/\n[ \t]+/g, " ");
  const line = head.split("\n").find((l) => l.startsWith(`${name}: `));
  return line
    ?.slice(name.length + 2)
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b64: string) => Buffer.from(b64, "base64").toString("utf8"));
}

describe("SmtpMailer", () => {
  it("sends a multipart message with the calendar file attached", async () => {
    // A stream transport builds the exact MIME an SMTP server would receive, without a network.
    let raw = "";
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
    const original = transport.sendMail.bind(transport);
    transport.sendMail = (async (mail: Parameters<typeof original>[0]) => {
      const info = await original(mail);
      raw = (info as unknown as { message: Buffer }).message.toString();
      return info;
    }) as typeof transport.sendMail;

    await new SmtpMailer(transport).send(message);

    expect(header(raw, "From")).toBe("عيادة بستان السدرة <bookings@mawid.example>");
    expect(header(raw, "To")).toBe("noura@example.com");
    expect(header(raw, "Subject")).toBe("تأكيد الحجز: استشارة");
    expect(raw).toContain("Content-Type: multipart/mixed");
    expect(raw).toContain("Content-Type: multipart/alternative");
    expect(raw).toMatch(/Content-Type: text\/calendar; charset=utf-8; method=PUBLISH;\s+name=appointment\.ics/);
    expect(raw).not.toContain("K7Q2XM"); // the log tag is not part of the mail
  });
});

describe("ConsoleMailer", () => {
  it("prints the whole message in development", async () => {
    const lines: string[] = [];
    await new ConsoleMailer(false, (line) => lines.push(line)).send(message);
    expect(lines.join("")).toContain("--- email to noura@example.com ---");
    expect(lines.join("")).toContain("secret-token");
    expect(lines.join("")).toContain("Attachments: appointment.ics");
  });

  it("never prints the body, and with it the manage link, in production", async () => {
    const lines: string[] = [];
    await new ConsoleMailer(true, (line) => lines.push(line)).send(message);
    expect(lines).toEqual([]);
  });
});
