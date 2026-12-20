import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../env";
import { log } from "../log";

export interface Message {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments: { filename: string; contentType: string; content: string }[];
  /** Identifies the message in logs, e.g. a booking reference. Never the body. */
  tag: string;
}

export interface Mailer {
  send(message: Message): Promise<void>;
}

export class SmtpMailer implements Mailer {
  constructor(private readonly transport: Transporter) {}

  static fromUrl(url: string): SmtpMailer {
    return new SmtpMailer(
      nodemailer.createTransport({
        url,
        // nodemailer's defaults are minutes long; a hung server should fail fast.
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      }),
    );
  }

  async send(message: Message): Promise<void> {
    const { tag, ...mail } = message;
    await this.transport.sendMail(mail);
    log.info("email sent", { tag });
  }
}

/**
 * Development stand-in: prints the message instead of sending it. In
 * production it prints nothing but a warning, because the body carries the
 * patient's manage link and logs are not the place for credentials.
 */
export class ConsoleMailer implements Mailer {
  constructor(
    private readonly production: boolean,
    private readonly write: (line: string) => void = (line) => process.stdout.write(line),
  ) {}

  async send(message: Message): Promise<void> {
    if (this.production) {
      log.warn("email not sent: SMTP_URL is not set", { tag: message.tag });
      return;
    }
    const attached = message.attachments.map((a) => a.filename).join(", ") || "none";
    this.write(
      `\n--- email to ${message.to} ---\nSubject: ${message.subject}\nAttachments: ${attached}\n\n${message.text}\n--- end email ---\n`,
    );
  }
}

const globalForMail = globalThis as unknown as { mawidMailer?: Mailer };

export function mailer(): Mailer {
  if (!globalForMail.mawidMailer) {
    const { SMTP_URL, NODE_ENV } = env();
    globalForMail.mawidMailer = SMTP_URL ? SmtpMailer.fromUrl(SMTP_URL) : new ConsoleMailer(NODE_ENV === "production");
  }
  return globalForMail.mawidMailer;
}
