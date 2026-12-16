import { NextResponse } from "next/server";
import { getAssignedDailyTrainerSession, getDailyTrainerWorkspaceContext } from "@/lib/server/dailyTrainerWorkspaceContext";
import { dailyQualityReportRow, parseDailyQualityReport, reportUuid } from "@/lib/server/dailyQualityReport.mjs";

const reply = (body: { error?: string; id?: string }, status: number) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  try {
    const context = await getDailyTrainerWorkspaceContext();
    if (!context.ok) return reply({ error: context.error }, context.status);
    const body = await request.json().catch(() => null);
    const report = parseDailyQualityReport(body);
    if (!report || typeof body?.sessionId !== "string" || !reportUuid.test(body.sessionId)) {
      return reply({ error: "Session, type, titre et description valides requis." }, 400);
    }
    const session = await getAssignedDailyTrainerSession(context, body.sessionId);
    if (!session) return reply({ error: "Session non affectée à ce formateur." }, 404);
    // Keep archived sessions out, even if the historical assignment remains visible.
    const { data: active, error: sessionError } = await context.admin.from("daily_sessions")
      .select("id,organisation_id").eq("id", session.id).eq("organisation_id", context.orgId).neq("status", "archived").maybeSingle();
    if (sessionError) throw sessionError;
    if (!active) return reply({ error: "Session indisponible." }, 404);
    const row = dailyQualityReportRow({ session: active, actor: { role: "trainer", id: context.trainerId }, report });
    if (!row) return reply({ error: "Contexte de signalement indisponible." }, 403);
    const { data, error } = await context.admin.from("daily_quality_actions").insert(row).select("id").single();
    if (error || !data?.id) throw error ?? new Error("Missing report id");
    return reply({ id: data.id }, 201);
  } catch {
    return reply({ error: "Impossible de confirmer l’enregistrement du signalement." }, 503);
  }
}
