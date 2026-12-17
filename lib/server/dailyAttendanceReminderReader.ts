import { simulateDailyAttendanceFromSnapshot, type DailyAttendanceReminderSnapshot } from "@/lib/server/dailyAttendanceReminderSimulation";
import type { getAdminSupabase } from "@/lib/server/clientNdaAccess";

type Admin = ReturnType<typeof getAdminSupabase>;
type Subject = { organisationId: string; sessionId: string; slotId: string } &
  ({ role: "learner"; enrolmentId: string } | { role: "trainer"; trainerId: string });
type Verified = { organisationId: string; sessionId: string; personId: string; email: string; notificationsPaused: boolean };
const LIMIT = 200;
const normalise = (value: unknown) => typeof value === "string" ? value.trim().toLowerCase() : "";
function source<T>(result: { data: unknown; error: unknown; count: number | null }): { complete: true; rows: T[] } | { complete: false } {
  if (result.error || !Array.isArray(result.data) || result.count !== result.data.length || result.data.length > LIMIT) return { complete: false };
  return { complete: true, rows: result.data };
}

/** End-of-slot is the legacy reminder phase, not its opening request. */
export function dueDailyReminder(slot: { slot_date: string; starts_at: string; ends_at: string }, now: number): boolean {
  if (!Number.isFinite(now)) return false;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const minutes = (time: string) => {
    const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(time);
    return m ? +m[1] * 60 + +m[2] : NaN;
  };
  const start = minutes(slot.starts_at), end = minutes(slot.ends_at);
  return slot.slot_date === `${fields.year}-${fields.month}-${fields.day}` && end > start &&
    +fields.hour * 60 + +fields.minute >= end;
}

export function legacyReminderIsClear(rows: { communication_type: string; metadata: unknown }[], slotId: string) {
  return rows.every(row => {
    if (row.communication_type !== "attendance_reminder") return true;
    const metadata = row.metadata as { attendance_slot_id?: unknown } | null;
    return typeof metadata?.attendance_slot_id === "string" && metadata.attendance_slot_id !== slotId;
  });
}

/** Scope, identity and pause must be verified by the internal caller. This does
 * not read any personal token, produce URLs, or reserve/send communications. */
export async function readDailyAttendanceReminderSimulation(admin: Admin, subject: Subject, verified: Verified | null, now: number) {
  const { organisationId, sessionId, slotId } = subject;
  const personId = subject.role === "trainer" ? subject.trainerId : subject.enrolmentId;
  if (!verified || !organisationId || !sessionId || !slotId || !personId ||
    verified.organisationId !== organisationId || verified.sessionId !== sessionId ||
    verified.personId !== personId || !normalise(verified.email) || verified.notificationsPaused !== false) return false;

  const [cutoff, sessions, slots, enrolments, records, proofs, history] = await Promise.all([
    admin.from("daily_attendance_reminder_activation").select("singleton,activated_at", { count: "exact" }).eq("singleton", true).limit(2),
    admin.from("daily_sessions").select("id,organisation_id,status,start_date,end_date,trainer_ids", { count: "exact" }).eq("id", sessionId).eq("organisation_id", organisationId).limit(2),
    admin.from("daily_attendance_slots").select("id,organisation_id,session_id,slot_date,starts_at,ends_at,status", { count: "exact" }).eq("id", slotId).eq("session_id", sessionId).eq("organisation_id", organisationId).limit(2),
    subject.role === "learner" ? admin.from("daily_session_enrolments").select("id,organisation_id,session_id,learner_id,status,daily_learners(id,organisation_id,email)", { count: "exact" }).eq("id", subject.enrolmentId).eq("session_id", sessionId).eq("organisation_id", organisationId).limit(2) : null,
    subject.role === "learner" ? admin.from("daily_attendance_records").select("organisation_id,session_id,slot_id,enrolment_id,status,signed_at,evidence_metadata", { count: "exact" }).eq("slot_id", slotId).eq("enrolment_id", subject.enrolmentId).eq("session_id", sessionId).eq("organisation_id", organisationId).limit(2) : null,
    subject.role === "trainer" ? admin.from("daily_documents").select("organisation_id,session_id,document_type,status,is_current,metadata", { count: "exact" }).eq("organisation_id", organisationId).eq("session_id", sessionId).eq("document_type", "trainer_signature_evidence").eq("is_current", true).limit(LIMIT) : null,
    admin.from("daily_communications").select("communication_type,metadata,enrolment_id", { count: "exact" }).eq("organisation_id", organisationId).eq("session_id", sessionId).eq("communication_type", "attendance_reminder").limit(LIMIT),
  ]);
  const slotSource = source<{ slot_date: string; starts_at: string; ends_at: string }>(slots);
  const historySource = source<{ communication_type: string; metadata: unknown; enrolment_id: string | null }>(history);
  if (!slotSource.complete || slotSource.rows.length !== 1 || !dueDailyReminder(slotSource.rows[0], now) ||
    !historySource.complete || !legacyReminderIsClear(historySource.rows.filter(row =>
      subject.role === "learner" ? row.enrolment_id === personId || row.enrolment_id === null : row.enrolment_id === null), slotId)) return false;
  const snapshot: DailyAttendanceReminderSnapshot = {
    daily_attendance_reminder_activation: source(cutoff),
    daily_sessions: source(sessions),
    daily_attendance_slots: source(slots),
    daily_session_enrolments: enrolments ? source(enrolments) : { complete: false },
    daily_attendance_records: records ? source(records) : { complete: false },
    daily_documents: proofs ? source(proofs) : { complete: false },
  };
  const common = { organisationId, sessionId, slotId, notificationsPaused: false, slotState: "due",
    identity: "verified", deliveryState: "not_reserved" } as const;
  if (subject.role === "trainer") return simulateDailyAttendanceFromSnapshot({ ...common, role: "trainer", trainerId: subject.trainerId }, snapshot, now);

  const enrol = source<{ learner_id: string; daily_learners: { id: string; organisation_id: string; email: string } }>(enrolments!);
  if (!enrol.complete || enrol.rows.length !== 1) return false;
  const { learner_id, daily_learners } = enrol.rows[0];
  if (!learner_id || daily_learners?.id !== learner_id || daily_learners.organisation_id !== organisationId ||
    normalise(daily_learners.email) !== normalise(verified.email)) return false;
  const portals = await admin.from("daily_portal_access_tokens").select("entity_email,status,expires_at,metadata", { count: "exact" })
    .eq("organisation_id", organisationId).eq("session_id", sessionId).eq("portal_type", "learner").eq("entity_key", `learner:${learner_id}`)
    .not("token", "is", null).neq("token", "").limit(2);
  const portal = source<{ entity_email: string; status: string; expires_at: string | null; metadata: { learner_id?: string; enrolment_id?: string } | null }>(portals);
  if (!portal.complete || portal.rows.length !== 1) return false;
  const p = portal.rows[0];
  if (normalise(p.entity_email) !== normalise(verified.email) || !["pending", "viewed"].includes(p.status) ||
    (p.expires_at !== null && !(Date.parse(p.expires_at) > now)) ||
    (p.metadata?.enrolment_id != null && p.metadata.enrolment_id !== subject.enrolmentId) ||
    (p.metadata?.learner_id != null && p.metadata.learner_id !== learner_id)) return false;
  return simulateDailyAttendanceFromSnapshot({ ...common, role: "learner", enrolmentId: subject.enrolmentId,
    portal: { organisationId, sessionId, enrolmentId: subject.enrolmentId, learnerId: learner_id, usable: true, token: "simulation_placeholder_not_a_credential" } },
    snapshot, now);
}
