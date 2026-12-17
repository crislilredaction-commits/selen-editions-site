import { createHash, timingSafeEqual } from "node:crypto";
import { readDailyAttendanceReminderSimulation } from "@/lib/server/dailyAttendanceReminderReader";

type ReadArguments = Parameters<typeof readDailyAttendanceReminderSimulation>;
const from = "hello@selen-editions.fr";
type Review = { from: string; to: string; subject: string; text: string; html: string };

export function dailyAttendanceReminderReviewDigest(subject: ReadArguments[1], review: Review) {
  return createHash("sha256").update(JSON.stringify([
    "daily-attendance-reminder:end:v1", subject.organisationId, subject.sessionId, subject.slotId,
    subject.role, subject.role === "trainer" ? subject.trainerId : subject.enrolmentId,
    review.from, review.to, review.subject, review.text, review.html,
  ])).digest("hex");
}

type RpcAdmin = ReadArguments[0] & {
  rpc(name: string, args: Record<string, string>): PromiseLike<{ data: unknown; error: unknown }>;
};

/** Consumer-only handoff. No HTTP entry point, transport or scheduling.
 * Approval digest must be loaded from a trusted owner-approval record, not from
 * browser input. The caller must pass the actual configured sender exactly. */
export async function reserveReviewedDailyAttendanceReminder(input: {
  admin: RpcAdmin;
  target: ReadArguments[1];
  verified: ReadArguments[2];
  review: Review;
  configuredFrom: string | undefined;
  ownerApprovedDigest: string | undefined;
  now: number;
}): Promise<"reserved" | "blocked"> {
  const { admin, target, verified, review, configuredFrom, ownerApprovedDigest, now } = input;
  if (!verified || !ownerApprovedDigest || !/^[a-f0-9]{64}$/.test(ownerApprovedDigest) ||
    ![from, "Selen Editions <hello@selen-editions.fr>"].includes(configuredFrom ?? "") ||
    review.from !== configuredFrom || review.to !== verified.email.trim().toLowerCase() ||
    !/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(review.to) || !review.subject.trim() ||
    /[\r\n]/.test(review.subject) || !review.text.trim() || !review.html.trim()) return "blocked";
  const expected = dailyAttendanceReminderReviewDigest(target, review);
  if (!timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(ownerApprovedDigest, "hex"))) return "blocked";

  try {
    if (!(await readDailyAttendanceReminderSimulation(admin, target, verified, now))) return "blocked";
    const reservation = await admin.rpc("reserve_approved_daily_attendance_reminder", {
      p_org: target.organisationId, p_session: target.sessionId, p_slot: target.slotId,
      p_role: target.role, p_recipient: target.role === "trainer" ? target.trainerId : target.enrolmentId,
      p_digest: ownerApprovedDigest,
    });
    return !reservation.error && reservation.data === true ? "reserved" : "blocked";
  } catch {
    // Includes an uncertain response: never attempt an automatic retry here.
    return "blocked";
  }
}
