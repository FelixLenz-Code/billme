import nodemailer from 'nodemailer';
import type { Attachment } from 'nodemailer/lib/mailer';
import { withRetry, shouldRetryNetworkError } from '../utils/retry';
import { logger } from '../utils/logger';

let lastEmailSent = 0;
const MIN_DELAY_MS = 1000;

const enforceRateLimit = async (): Promise<void> => {
  const now = Date.now();
  const elapsed = now - lastEmailSent;
  if (elapsed < MIN_DELAY_MS && lastEmailSent > 0) {
    const delay = MIN_DELAY_MS - elapsed;
    logger.debug('EmailService', `Rate limiting: waiting ${delay}ms`);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
};

export interface EmailOptions {
  from: {
    name: string;
    email: string;
  };
  to: {
    name: string;
    email: string;
  };
  subject: string;
  text: string;
  html?: string;
  // Either a file path or the content itself (e.g. a PDF decrypted in memory).
  attachments?: Array<{
    filename: string;
    path?: string;
    content?: Uint8Array;
  }>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  auth: {
    user: string;
    pass: string;
  };
}

export interface ResendConfig {
  apiKey: string;
}

export interface EmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

// Logs must not contain full customer e-mail addresses.
export const maskEmail = (email: string): string => {
  const [local = '', domain = ''] = email.split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : '***';
};

const isLocalSmtpHost = (host: string): boolean =>
  ['localhost', '127.0.0.1', '::1'].includes(host.trim().toLowerCase());

// Without implicit TLS (port 465) the connection must still be upgraded via
// STARTTLS: otherwise an attacker on the network can strip STARTTLS and read
// the SMTP password and the invoice. Only a local relay may stay plaintext.
export const createSmtpTransport = (config: SmtpConfig) =>
  nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure && !isLocalSmtpHost(config.host),
    auth: {
      user: config.auth.user,
      pass: config.auth.pass,
    },
  });

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Plain text -> HTML body: escape first, then keep line breaks.
export const textToHtml = (text: string): string => escapeHtml(text).replace(/\r?\n/g, '<br>');

// Display names must not break out of the quoted-string in a header.
const headerName = (name: string): string => name.replace(/[\r\n"\\<>]/g, ' ').trim();

export const sendViaSMTP = async (
  config: SmtpConfig,
  options: EmailOptions,
): Promise<EmailResult> => {
  await enforceRateLimit();

  try {
    const transporter = createSmtpTransport(config);

    await transporter.verify();

    const attachments: Attachment[] = (options.attachments ?? []).map((att) =>
      att.content
        ? { filename: att.filename, content: Buffer.from(att.content) }
        : { filename: att.filename, path: att.path },
    );

    const info = await withRetry(
      () => transporter.sendMail({
        from: { name: headerName(options.from.name), address: options.from.email },
        to: { name: headerName(options.to.name), address: options.to.email },
        subject: options.subject,
        text: options.text,
        html: options.html ?? textToHtml(options.text),
        attachments,
      }),
      {
        maxAttempts: 3,
        delayMs: 2000,
        shouldRetry: shouldRetryNetworkError,
        context: 'EmailService:SMTP',
      }
    );

    lastEmailSent = Date.now();
    logger.info('EmailService', 'Email sent successfully via SMTP', { to: maskEmail(options.to.email) });

    return {
      success: true,
      messageId: info.messageId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('EmailService', 'Failed to send email via SMTP', error as Error, { to: maskEmail(options.to.email) });
    return {
      success: false,
      error: message,
    };
  }
};

export const sendViaResend = async (
  config: ResendConfig,
  options: EmailOptions,
): Promise<EmailResult> => {
  await enforceRateLimit();

  try {
    const fs = await import('fs/promises');

    const attachments = await Promise.all(
      (options.attachments ?? []).map(async (att) => {
        const content = att.content
          ? Buffer.from(att.content).toString('base64')
          : await fs.readFile(att.path ?? '', { encoding: 'base64' });
        return {
          filename: att.filename,
          content,
        };
      }),
    );

    const response = await withRetry(
      () => fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          from: `"${headerName(options.from.name)}" <${options.from.email}>`,
          to: [`"${headerName(options.to.name)}" <${options.to.email}>`],
          subject: options.subject,
          text: options.text,
          html: options.html ?? textToHtml(options.text),
          attachments,
        }),
      }),
      {
        maxAttempts: 3,
        delayMs: 1000,
        shouldRetry: (error) => {
          if (shouldRetryNetworkError(error)) return true;
          if (error instanceof Response) return error.status >= 500;
          return false;
        },
        context: 'EmailService:Resend',
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('EmailService', 'Resend API returned error', undefined, {
        status: response.status,
        error: errorText
      });
      return {
        success: false,
        error: `Resend API error: ${response.status} - ${errorText}`,
      };
    }

    const result = (await response.json()) as { id: string };

    lastEmailSent = Date.now();
    logger.info('EmailService', 'Email sent successfully via Resend', { to: maskEmail(options.to.email) });

    return {
      success: true,
      messageId: result.id,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('EmailService', 'Failed to send email via Resend', error as Error, { to: maskEmail(options.to.email) });
    return {
      success: false,
      error: message,
    };
  }
};

export const sendEmail = async (
  provider: 'smtp' | 'resend',
  providerConfig: SmtpConfig | ResendConfig,
  options: EmailOptions,
): Promise<EmailResult> => {
  if (provider === 'smtp') {
    return sendViaSMTP(providerConfig as SmtpConfig, options);
  } else {
    return sendViaResend(providerConfig as ResendConfig, options);
  }
};

export const testEmailConfig = async (
  provider: 'smtp' | 'resend',
  providerConfig: SmtpConfig | ResendConfig,
): Promise<EmailResult> => {
  if (provider === 'smtp') {
    const config = providerConfig as SmtpConfig;
    try {
      const transporter = createSmtpTransport(config);

      await transporter.verify();

      return {
        success: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        error: `SMTP-Verbindung fehlgeschlagen: ${message}`,
      };
    }
  } else {
    const config = providerConfig as ResendConfig;

    if (!config.apiKey.startsWith('re_')) {
      return {
        success: false,
        error: 'Ungültiges Resend API-Key Format. Der Key muss mit "re_" beginnen.',
      };
    }

    try {
      const response = await fetch('https://api.resend.com/api-keys', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          return {
            success: false,
            error: 'Resend API-Key ungültig oder nicht autorisiert.',
          };
        }
        const errorText = await response.text();
        return {
          success: false,
          error: `Resend API-Fehler: ${response.status} - ${errorText}`,
        };
      }

      return {
        success: true,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        success: false,
        error: `Resend-Verbindung fehlgeschlagen: ${message}`,
      };
    }
  }
};
