import { Resend } from "resend";
import { deliverReviewedSelenAttendanceReminder } from "@/lib/server/dailyAttendanceReminderTransport";

const SELEN = "hello@selen-editions.fr";
const VALID_FROM = new Set([SELEN, "Selen Editions <hello@selen-editions.fr>"]);
type Handoff = Parameters<typeof deliverReviewedSelenAttendanceReminder>[0];
type Send = Resend["emails"]["send"];
type Client = { emails: { send: Send } };
type Config = Readonly<{ enabled: boolean; apiKey?: string; from?: string }>;

/**
 * Unwired server adapter. The future caller must derive its switch and settings from
 * trusted configuration, not a request. No fallback address. The existing handoff
 * rechecks eligibility and requires the exact recorded owner approval before send.
 */
export async function transmitApprovedAttendanceReminder(
  input: Handoff,
  config: Config,
  createClient: (key: string) => Client = key => new Resend(key),
): ReturnType<typeof deliverReviewedSelenAttendanceReminder> {
  const credential = config.apiKey?.trim();
  const from = config.from;
  if (config.enabled !== true || !credential || !from || !VALID_FROM.has(from)
    || input.configuredFrom !== from || input.review.from !== from) return { outcome: "not_sent" };
  let client: Client;
  try { client = createClient(credential); } catch { return { outcome: "not_sent" }; }
  return deliverReviewedSelenAttendanceReminder(input, {
    send(message, options) {
      // Deliberately pass only the modelled fields. No CC/BCC, attachments, or alternate sender.
      const { to, subject, text, html } = message;
      return client.emails.send({ from, replyTo: SELEN, to, subject, text, html }, {
        idempotencyKey: options.idempotencyKey,
      });
    },
  });
}
