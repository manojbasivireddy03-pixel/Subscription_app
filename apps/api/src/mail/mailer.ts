import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpConfig } from '../config';
import type { Log, Mailer, MailMessage } from '../core/context';
import { AppError } from '../core/errors';

/** Sends through the SMTP server in the configuration. */
export class SmtpMailer implements Mailer {
  readonly delivers = true;
  private readonly transport: Transporter;

  constructor(
    private readonly smtp: SmtpConfig,
    private readonly log: Log,
  ) {
    this.transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass } } : {}),
    });
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.transport.sendMail({ from: this.smtp.from, ...message });
    } catch (error) {
      this.log.error(
        `Email to ${message.to} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new AppError(
        'INTERNAL',
        'The email could not be sent. Check the mail server settings and try again.',
      );
    }
  }
}

/**
 * No mail server configured. Development writes the email to the log so the link can still be
 * followed; production refuses, rather than pretending the email went out.
 */
export class UnconfiguredMailer implements Mailer {
  readonly delivers = false;

  constructor(
    private readonly log: Log,
    private readonly isProduction: boolean,
  ) {}

  async send(message: MailMessage): Promise<void> {
    if (this.isProduction) {
      this.log.warn(`Email to ${message.to} not sent: SMTP_HOST is not configured`);
      throw new AppError(
        'INTERNAL',
        'Email is not set up on this server yet, so nothing was sent. Ask your administrator to configure SMTP.',
      );
    }
    this.log.info(
      `[dev mail, not sent] To: ${message.to} | Subject: ${message.subject}\n${message.text}`,
    );
  }
}
