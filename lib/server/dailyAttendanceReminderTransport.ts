import { dailyAttendanceReminderUrl } from "@/lib/dailyAttendanceReminderLinks";
import { dailyAttendanceReminderReviewDigest, reserveReviewedDailyAttendanceReminder } from "@/lib/server/dailyAttendanceReminderHandoff";

const SELEN_EMAIL = "hello@selen-editions.fr";
const SELEN_FROM = new Set([SELEN_EMAIL, "Selen Editions <hello@selen-editions.fr>"]);
const cleanAddress = /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const label = (raw: string, limit: number) => raw.trim().replace(/\s+/g, " ").slice(0, limit);

type Destination = { role: "trainer"; sessionId: string } | { role: "learner"; portalToken: string };
type Handoff = Parameters<typeof reserveReviewedDailyAttendanceReminder>[0];
type ProviderEnvelope = Readonly<Handoff["review"] & { replyTo: typeof SELEN_EMAIL }>;

/** Constructs an exact preview from already verified server-side inputs. Does not read or mint a portal token. */
export function prepareSelenAttendanceReminder(input: {
  configuredFrom?: string;
  verifiedEmail: string;
  trainingTitle: string;
  slotLabel: string;
  destination: Destination;
}): Handoff["review"] | null {
  const { configuredFrom, destination } = input;
  if (!configuredFrom || !SELEN_FROM.has(configuredFrom)) return null;
  const to = input.verifiedEmail.trim().toLowerCase();
  const url = dailyAttendanceReminderUrl(destination);
  const title = label(input.trainingTitle, 130);
  const slot = label(input.slotLabel, 120);
  if (!cleanAddress.test(to) || !url || !title || !slot) return null;
  const subject = `Rappel d’émargement · ${title}`;
  const message = `Votre présence reste à confirmer pour la formation « ${title} » (${slot}).`;
  const action = destination.role === "trainer" ? "Ouvrir mon espace formateur" : "Ouvrir mon espace apprenant";
  const footer = "Ce lien est personnel. Ne le transmettez pas.";
  const text = ["Bonjour,", "", message, "", action + " :", url, "", footer, "", "Selen Editions"].join("\n");
  const html = `<p>Bonjour,</p><p>${escapeHtml(message)}</p><p><a href="${escapeHtml(url)}">${action}</a></p><p>${footer}</p><p>Selen Editions</p>`;
  return { from: configuredFrom, to, subject, text, html };
}

type SelenProvider = {
  send(message: ProviderEnvelope, options: { idempotencyKey: string }): Promise<{
    data?: { id?: string } | null;
    error?: unknown;
  }>;
};

/**
 * Transport boundary only: no route, schedule, environment flag or production provider.
 * The controller must supply server-derived identity and a current owner approval, and
 * persist the outcome. A provider ID means accepted, not delivered.
 */
export async function deliverReviewedSelenAttendanceReminder(
  input: Handoff,
  provider: SelenProvider | null,
): Promise<{ outcome: "not_sent" | "uncertain" } | { outcome: "accepted"; providerId: string }> {
  if (!provider || !input.configuredFrom || !SELEN_FROM.has(input.configuredFrom)) return { outcome: "not_sent" };
  const draft = Object.freeze({ ...input.review });
  const target = Object.freeze({ ...input.target });
  const reservation = await reserveReviewedDailyAttendanceReminder({ ...input, target, review: draft });
  if (reservation !== "reserved") return { outcome: "not_sent" };
  const idempotencyKey = "daily-attendance-v1-" + dailyAttendanceReminderReviewDigest(target, draft);
  try {
    const response = await provider.send({ ...draft, replyTo: SELEN_EMAIL }, { idempotencyKey });
    if (response.error || !response.data?.id) return { outcome: "uncertain" };
    return { outcome: "accepted", providerId: response.data.id };
  } catch {
    // The durable claim is not released. An apparently failed request may have been accepted.
    return { outcome: "uncertain" };
  }
}
