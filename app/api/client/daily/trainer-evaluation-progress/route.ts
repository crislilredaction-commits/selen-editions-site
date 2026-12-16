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
    if (!session) return reply("Session non affectée à ce formateur.", 404);
    const [enrolments, theoretical, recorded] = await Promise.all([
      context.admin.from("daily_session_enrolments").select("id")
        .eq("organisation_id", context.orgId).eq("session_id", session.id).not("status", "in", "(cancelled,declined,abandoned)"),
      context.admin.from("daily_learning_assessment_responses").select("enrolment_id,submitted_at")
        .eq("organisation_id", context.orgId).eq("session_id", session.id),
      context.admin.from("daily_learning_assessments").select("enrolment_id,outcome,assessed_at")
        .eq("organisation_id", context.orgId).eq("session_id", session.id),
    ]);
    if (enrolments.error || theoretical.error || recorded.error) return reply("Suivi des évaluations indisponible.", 503);
    const scope = new Set((enrolments.data ?? []).map(row => row.id));
    const completed = new Set([
      ...(theoretical.data ?? []).filter(row => !!row.submitted_at),
      ...(recorded.data ?? []).filter(row => !!row.assessed_at && ["achieved", "partially_achieved", "not_achieved"].includes(row.outcome)),
    ].map(row => row.enrolment_id).filter(id => scope.has(id)));
    return NextResponse.json({ completed_enrolment_ids: [...completed] }, { headers });
  } catch {
    return reply("Suivi des évaluations indisponible.", 503);
  }
}
