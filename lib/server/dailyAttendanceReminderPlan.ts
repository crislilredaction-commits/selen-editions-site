import { dailyAttendanceReminderUrl } from "@/lib/dailyAttendanceReminderLinks";

type ScopedTarget = {
  organisationId: string;
  sessionId: string;
  slotId: string;
  /** Must be read from the organisation's actual preferences; unknown is not consent. */
  notificationsPaused: boolean | null;
  slotState: "due" | "not_due" | "unknown";
  deliveryState: "not_reserved" | "reserved" | "unknown";
};
type LearnerTarget = ScopedTarget & {
  role: "learner";
  enrolmentId: string;
  identity: "verified" | "ambiguous" | "unavailable";
  portal: { token: string; organisationId: string; sessionId: string; enrolmentId: string; usable: boolean } | null;
  presence: { status: string; signedAt: string | null; reviewState: string | null } | null;
};
type TrainerTarget = ScopedTarget & {
  role: "trainer";
  trainerId: string;
  identity: "verified" | "ambiguous" | "unavailable";
  assigned: boolean;
  signature: "missing" | "signed" | "unknown";
};

export type DailyAttendanceReminderTarget = LearnerTarget | TrainerTarget;

/** Dry-run only. Verified evidence and schedule are supplied by the caller.
 *  Never generates new credentials, reserves a message, opens a slot or sends.
 *  A future sender must resolve these inputs again under a durable reservation. */
export function previewDailyAttendanceReminder(target: DailyAttendanceReminderTarget) {
  if (!target.organisationId || !target.sessionId || !target.slotId ||
    target.notificationsPaused !== false || target.slotState !== "due" ||
    target.deliveryState !== "not_reserved" || target.identity !== "verified") return null;

  if (target.role === "trainer") {
    if (!target.trainerId || !target.assigned || target.signature !== "missing") return null;
    const url = dailyAttendanceReminderUrl({ role: "trainer", sessionId: target.sessionId });
    return url ? { url, reservationScope: [target.organisationId, target.sessionId, target.slotId, target.role, target.trainerId] } : null;
  }

  const { presence, portal, enrolmentId } = target;
  if (!enrolmentId || presence?.status !== "pending" || presence.signedAt ||
    presence.reviewState === "awaiting_validation" ||
    (presence.reviewState !== null && presence.reviewState !== "rejected") ||
    !portal?.usable || portal.organisationId !== target.organisationId ||
    portal.sessionId !== target.sessionId || portal.enrolmentId !== enrolmentId) return null;
  const url = dailyAttendanceReminderUrl({ role: "learner", portalToken: portal.token });
  return url ? { url, reservationScope: [target.organisationId, target.sessionId, target.slotId, target.role, enrolmentId] } : null;
}
