import { canRemindSessionAfterActivation } from "@/lib/server/dailyAttendanceReminderActivation";
import { previewDailyAttendanceReminder, type DailyAttendanceReminderTarget } from "@/lib/server/dailyAttendanceReminderPlan";

type Scope = { organisation_id: string; session_id: string };
type Session = { id: string; organisation_id: string; status: string; start_date: string | null; end_date: string | null; trainer_ids: readonly string[] };
type Slot = Scope & { id: string; status: string; slot_date: string };
type Enrolment = Scope & { id: string; learner_id: string; status: string };
type RecordRow = Scope & { slot_id: string; enrolment_id: string; status: string; signed_at: string | null; evidence_metadata: { late_review?: { state?: unknown } | null } | null };
type DocumentRow = Scope & { document_type: string; status: string; is_current: boolean; metadata: { trainer_profile_id?: string; slot_id?: string } | null };
type Source<T> = { complete: true; rows: readonly T[] } | { complete: false };

/** Read-only snapshot of canonical rows. A failed, truncated or skipped read is
 * incomplete, not an empty set. This adapter does not obtain the snapshot. */
export type DailyAttendanceReminderSnapshot = {
  daily_attendance_reminder_activation: Source<{ singleton: boolean; activated_at: string }>;
  daily_sessions: Source<Session>;
  daily_attendance_slots: Source<Slot>;
  daily_session_enrolments: Source<Enrolment>;
  daily_attendance_records: Source<RecordRow>;
  daily_documents: Source<DocumentRow>;
};

type Common = Pick<DailyAttendanceReminderTarget, "organisationId" | "sessionId" | "slotId" | "notificationsPaused" | "slotState" | "deliveryState" | "identity">;
type Learner = Extract<DailyAttendanceReminderTarget, { role: "learner" }>;
type Candidate = Common & (
  | Pick<Extract<DailyAttendanceReminderTarget, { role: "trainer" }>, "role" | "trainerId">
  | (Pick<Learner, "role" | "enrolmentId"> & { portal: (NonNullable<Learner["portal"]> & { learnerId: string }) | null })
);

function unique<T>(source: Source<T>, match: (row: T) => boolean): T | null {
  if (!source.complete) return null;
  const rows = source.rows.filter(match);
  return rows.length === 1 ? rows[0] : null;
}

/** Pure simulation: returns a decision only, never a personal URL, a token,
 * or a reservation. The caller supplies verified access/identity and timing. */
export function simulateDailyAttendanceFromSnapshot(
  candidate: Candidate,
  snapshot: DailyAttendanceReminderSnapshot,
  now: number,
): boolean {
  const within = (row: Scope) => row.organisation_id === candidate.organisationId && row.session_id === candidate.sessionId;
  const session = unique(snapshot.daily_sessions,
    row => row.id === candidate.sessionId && row.organisation_id === candidate.organisationId);
  const slot = unique(snapshot.daily_attendance_slots, row => within(row) && row.id === candidate.slotId);
  if (session?.status !== "ready" || slot?.status !== "open") return false;
  const activation = unique(snapshot.daily_attendance_reminder_activation, row => row.singleton === true);
  if (!canRemindSessionAfterActivation({ startDate: session.start_date, endDate: session.end_date,
    slotDate: slot.slot_date, activatedAt: activation?.activated_at, now })) return false;

  if (candidate.role === "trainer") {
    if (!Array.isArray(session.trainer_ids) || !session.trainer_ids.includes(candidate.trainerId) || !snapshot.daily_documents.complete) return false;
    const evidence = snapshot.daily_documents.rows.some(row => {
      if (!within(row) || row.document_type !== "trainer_signature_evidence" || !row.is_current) return false;
      const { trainer_profile_id, slot_id } = row.metadata ?? {};
      // Current evidence for this person/slot, or one we cannot safely attribute,
      // prevents a reminder even if the current evidence state is undecided.
      return (!trainer_profile_id || trainer_profile_id === candidate.trainerId) &&
        (!slot_id || slot_id === candidate.slotId);
    });
    return !evidence && previewDailyAttendanceReminder({ ...candidate, assigned: true, signature: "missing" }) !== null;
  }

  const enrolment = unique(snapshot.daily_session_enrolments, row => within(row) && row.id === candidate.enrolmentId);
  const record = unique(snapshot.daily_attendance_records, row =>
    within(row) && row.slot_id === candidate.slotId && row.enrolment_id === candidate.enrolmentId);
  if (enrolment?.status !== "confirmed" || !enrolment.learner_id || !record ||
    candidate.portal?.learnerId !== enrolment.learner_id || record.signed_at !== null) return false;
  const review = record.evidence_metadata?.late_review;
  const reviewState = review?.state;
  if (review && typeof reviewState !== "string") return false;
  return previewDailyAttendanceReminder({
    ...candidate, presence: { status: record.status, signedAt: record.signed_at, reviewState: typeof reviewState === "string" ? reviewState : null },
  }) !== null;
}
