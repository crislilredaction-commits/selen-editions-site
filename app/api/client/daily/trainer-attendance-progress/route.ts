import { NextResponse } from "next/server";
import { getAssignedDailyTrainerSession, getDailyTrainerWorkspaceContext } from "@/lib/server/dailyTrainerWorkspaceContext";

const headers = { "Cache-Control": "private, no-store" };
const reply = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function GET(request: Request) {
  try {
    const context = await getDailyTrainerWorkspaceContext();
    if (!context.ok) return reply(context.error, context.status);
    const sessionId = new URL(request.url).searchParams.get("session_id") ?? "";
    if (!sessionId) return reply("Session requise.", 400);
    const session = await getAssignedDailyTrainerSession(context, sessionId);
    if (!session || session.status === "archived") return reply("Session non affectée ou indisponible.", 404);
    const [slots, enrolments, attendance, trainer] = await Promise.all([
      context.admin.from("daily_attendance_slots").select("id", { count: "exact" })
        .eq("organisation_id", context.orgId).eq("session_id", session.id).neq("status", "cancelled"),
      context.admin.from("daily_session_enrolments").select("id", { count: "exact" })
        .eq("organisation_id", context.orgId).eq("session_id", session.id).in("status", ["confirmed", "completed"]),
      context.admin.from("daily_attendance_records").select("slot_id,enrolment_id,signed_at,status", { count: "exact" })
        .eq("organisation_id", context.orgId).eq("session_id", session.id),
      context.admin.from("daily_documents").select("metadata", { count: "exact" })
        .eq("organisation_id", context.orgId).eq("session_id", session.id).eq("document_type", "trainer_signature_evidence")
        .eq("is_current", true).eq("status", "signed").contains("metadata", { trainer_profile_id: context.trainerId }),
    ]);
    if ([slots, enrolments, attendance, trainer].some(result => result.error || !result.data || result.count !== result.data.length))
      return reply("Avancement des émargements indisponible.", 503);
    const slotIds = new Set((slots.data ?? []).map(row => row.id));
    const enrolledIds = new Set((enrolments.data ?? []).map(row => row.id));
    const signedLearnerSlots = new Set((attendance.data ?? []).filter(row =>
      row.status === "present" && !!row.signed_at && slotIds.has(row.slot_id) && enrolledIds.has(row.enrolment_id),
    ).map(row => `${row.slot_id}/${row.enrolment_id}`));
    const signedTrainerSlots = new Set((trainer.data ?? []).flatMap(row => {
      const metadata = row.metadata as { slot_id?: string; trainer_profile_id?: string } | null;
      return metadata?.trainer_profile_id === context.trainerId && metadata.slot_id && slotIds.has(metadata.slot_id) ? [metadata.slot_id] : [];
    }));
    return NextResponse.json({
      trainerSigned: signedTrainerSlots.size, trainerExpected: slotIds.size,
      learnerSigned: signedLearnerSlots.size, learnerExpected: enrolledIds.size * slotIds.size,
    }, { headers });
  } catch {
    return reply("Avancement des émargements indisponible.", 503);
  }
}
