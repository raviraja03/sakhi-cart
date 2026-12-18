import nodemailer from 'nodemailer';
import { MessagingError, withTimeout } from './errors.js';

/**
 * E-mail over SMTP, which every e-mail service offers (Amazon SES, Zoho ZeptoMail, SendGrid, Google Workspace, a
 * company mail server). Settings: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD, EMAIL_FROM, EMAIL_REPLY_TO.
 * A permanent refusal (5xx: no such mailbox, rejected sender) is not retried; connection problems and 4xx are.
 */
export function smtpProvider(config) {
  const { smtp } = config;
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.password ?? '' } : undefined,
    connectionTimeout: config.timeoutMs,
    greetingTimeout: config.timeoutMs,
    socketTimeout: config.timeoutMs,
  });
  return {
    name: 'smtp',
    channel: 'EMAIL',
    live: true,
    async send({ to, subject, text, html }) {
      try {
        const info = await withTimeout(transport.sendMail({ from: config.from, replyTo: config.replyTo ?? undefined, to, subject, text, html }), 'The mail server');
        return { messageId: info.messageId ?? null };
      } catch (error) {
        if (error instanceof MessagingError) throw error;
        const code = Number(error.responseCode);
        const permanent = code >= 500 && code < 600;
        throw new MessagingError(`E-mail not accepted: ${String(error.response ?? error.message).slice(0, 300)}`, { retryable: !permanent, code: error.code ?? null, status: code || null });
      }
    },
  };
}
