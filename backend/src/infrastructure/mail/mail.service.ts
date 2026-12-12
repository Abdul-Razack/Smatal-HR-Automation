import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface MailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

export interface SendMailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  attachments?: MailAttachment[];
}

export interface SendMailResult {
  messageId: string;
  previewUrl: string | null;
  isTestEmail: boolean;
}

/**
 * Sends transactional emails via Nodemailer.
 * Uses configured SMTP env vars when present, and falls back to an Ethereal
 * test account so emails can be previewed safely in development/testing.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private isTestMode = false;
  private defaultFrom = 'Smatal HR <hr@smatal.com>';

  constructor(@Optional() private readonly configService?: ConfigService) {}

  private getConfig(key: string): string | undefined {
    return this.configService?.get<string>(key) ?? process.env[key];
  }

  private async getTransporter(): Promise<Transporter> {
    if (this.transporter) {
      return this.transporter;
    }

    const host = this.getConfig('SMTP_HOST')?.trim();
    const user = this.getConfig('SMTP_USER')?.trim();
    const pass = this.getConfig('SMTP_PASS')?.trim();
    const configuredFrom = this.getConfig('MAIL_FROM')?.trim();
    const isPlaceholderFrom =
      !configuredFrom ||
      configuredFrom === 'test@example.com' ||
      configuredFrom === 'noreply@smatal.com';

    if (host && user && pass) {
      this.defaultFrom = isPlaceholderFrom
        ? `Smatal HR <${user}>`
        : configuredFrom;
      const port = Number(this.getConfig('SMTP_PORT') || 587);
      const secure =
        String(this.getConfig('SMTP_SECURE') || '').toLowerCase() === 'true' ||
        port === 465;

      this.isTestMode = false;
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
      });
      this.logger.log(`Configured Nodemailer SMTP transport (${host}:${port}, from=${this.defaultFrom})`);
      return this.transporter;
    }

    if (configuredFrom) {
      this.defaultFrom = configuredFrom;
    }

    const testAccount = await nodemailer.createTestAccount();
    this.isTestMode = true;
    this.transporter = nodemailer.createTransport({
      host: testAccount.smtp.host,
      port: testAccount.smtp.port,
      secure: testAccount.smtp.secure,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    this.logger.log(
      `Configured Ethereal test email transport (${testAccount.user})`,
    );
    return this.transporter;
  }

  public async sendMail(input: SendMailInput): Promise<SendMailResult> {
    const transporter = await this.getTransporter();
    const from = input.from || this.defaultFrom;

    try {
      const info = await transporter.sendMail({
        from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
        attachments: input.attachments,
      });

      const preview = this.isTestMode
        ? nodemailer.getTestMessageUrl(info) || null
        : null;

      if (preview) {
        this.logger.log(`[TEST EMAIL] Preview URL: ${preview}`);
      } else {
        this.logger.log(
          `Email sent to ${Array.isArray(input.to) ? input.to.join(', ') : input.to} (messageId=${info.messageId})`,
        );
      }

      return {
        messageId: info.messageId,
        previewUrl: preview,
        isTestEmail: this.isTestMode,
      };
    } catch (err: any) {
      this.transporter = null;
      const rawMessage = err?.message || String(err);
      this.logger.error(`Nodemailer sendMail failed: ${rawMessage}`);
      if (
        err?.responseCode === 535 ||
        rawMessage.includes('535-5.7.8') ||
        rawMessage.includes('Username and Password not accepted')
      ) {
        throw new Error(
          'SMTP login rejected (535). Gmail requires a 16-character App Password (normal Gmail login passwords are blocked). Generate one at myaccount.google.com/apppasswords and put it in SMTP_PASS inside backend/.env.',
        );
      }
      throw err;
    }
  }
}
