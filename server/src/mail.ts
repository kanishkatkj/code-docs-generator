import { createTransport } from 'nodemailer';

export interface Mailer {
  send(mail: { to: string; subject: string; text: string }): Promise<void>;
  /** Emails are only shown in the terminal, so the page can say where to look. */
  terminal?: boolean;
}

/** Sends through any email service that offers SMTP. */
export function smtpMailer(url: string, from: string): Mailer {
  const transport = createTransport(url);
  return { send: async (mail) => { await transport.sendMail({ from, ...mail }); } };
}

/** For your own computer, where no email service is set up. */
export const terminalMailer: Mailer = {
  terminal: true,
  send: async ({ to, subject, text }) => console.log(`\n--- Email to ${to}: ${subject} ---\n${text}\n---\n`),
};
