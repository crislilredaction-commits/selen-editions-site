import { attendanceParisClock } from "@/lib/server/dailyAttendance";

export const DAILY_SHARED_ATTENDANCE_CONSENT =
  "Je confirme être la personne désignée, être présente à ce créneau et tracer moi-même ma signature sur l’appareil du formateur. Ma signature et son horodatage seront conservés dans le dossier de formation.";

export function sharedAttendanceSlotIsOpen(slot: {
  mode: string; status: string; slot_date: string; starts_at: string; ends_at: string;
}, now = new Date()) {
  const clock = attendanceParisClock(now);
  const minutes = (value: string) => {
    const m = /^(0\d|1\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(value);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const from = minutes(slot.starts_at), to = minutes(slot.ends_at);
  return slot.mode === "presentiel" && slot.status === "open" && clock.date === slot.slot_date &&
    from < to && clock.minutes >= from && clock.minutes < to;
}

export function canCollectSharedSignature(record?: {
  status?: string; signed_at?: string | null; signature_storage_path?: string | null;
  validated_at?: string | null; evidence_metadata?: unknown;
}) {
  if (!record) return true;
  const meta = record.evidence_metadata;
  return record.status === "pending" && !record.signed_at && !record.signature_storage_path && !record.validated_at &&
    !(meta && typeof meta === "object" && ("late_review" in meta || "late_attendance" in meta));
}
