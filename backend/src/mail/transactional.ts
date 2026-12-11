import nodemailer, { type Transporter } from 'nodemailer';

export interface OutboundMail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Sends product emails (verification links, password resets). Separate from the mail plane. */
export interface Mailer {
  readonly kind: 'smtp' | 'notify' | 'console';
  send(mail: OutboundMail): Promise<void>;
}

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export class SmtpMailer implements Mailer {
  readonly kind = 'smtp' as const;
  private readonly transport: Transporter;

  constructor(private readonly settings: SmtpSettings) {
    this.transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: settings.user ? { user: settings.user, pass: settings.pass } : undefined,
    });
  }

  async send(mail: OutboundMail): Promise<void> {
    await this.transport.sendMail({
      from: this.settings.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
  }
}

export interface NotifySettings {
  baseUrl: string;
  apiKey: string;
  from: string;
}

/** Sends through the Rokesh Notify API (POST /v1/send). The key is read from env, never stored. */
export class NotifyMailer implements Mailer {
  readonly kind = 'notify' as const;

  constructor(private readonly settings: NotifySettings) {}

  async send(mail: OutboundMail): Promise<void> {
    const response = await fetch(`${this.settings.baseUrl.replace(/\/+$/, '')}/v1/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.settings.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.settings.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Notify send failed with HTTP ${response.status}`);
  }
}

/**
 * Used when no SMTP host is configured (local dev and tests). Keeps what it "sent" in memory so
 * tests can read the link, and prints it so a developer can click it.
 */
export class ConsoleMailer implements Mailer {
  readonly kind = 'console' as const;
  readonly sent: OutboundMail[] = [];

  constructor(private readonly echo = false) {}

  async send(mail: OutboundMail): Promise<void> {
    this.sent.push(mail);
    if (this.echo) {
      console.log(`[mailer:console] to=${mail.to} subject="${mail.subject}"\n${mail.text}\n`);
    }
  }
}

export function createMailer(
  settings: { notify: NotifySettings | null; smtp: SmtpSettings | null },
  echo: boolean,
): Mailer {
  if (settings.notify) return new NotifyMailer(settings.notify);
  if (settings.smtp) return new SmtpMailer(settings.smtp);
  return new ConsoleMailer(echo);
}
