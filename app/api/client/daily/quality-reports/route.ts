import { NextResponse } from "next/server";
import { getDailyOrganisationContext } from "@/lib/server/dailyOrganisationContext";
import { dailyQualityReportRow, parseDailyQualityReport, reportUuid } from "@/lib/server/dailyQualityReport.mjs";

const reply = (body: { error?: string; id?: string }, status: number) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  try {
    const context = await getDailyOrganisationContext(request, "sessions");
    if (!context.ok) return reply({ error: context.error }, context.status);
    if (context.assisted) return reply({ error: "Connectez-vous directement à votre espace organisme." }, 403);
    const body = await request.json().catch(() => null);
    const report = parseDailyQualityReport(body);
    if (!report || typeof body?.sessionId !== "string" || !reportUuid.test(body.sessionId)) {
      return reply({ error: "Session, type, titre et description valides requis." }, 400);
    }
    const { data: session, error: sessionError } = await context.admin.from("daily_sessions")
      .select("id,organisation_id").eq("id", body.sessionId).eq("organisation_id", context.organisationId)
      .neq("status", "archived").maybeSingle();
    if (sessionError) throw sessionError;
    if (!session) return reply({ error: "Session introuvable." }, 404);
    const row = dailyQualityReportRow({ session, actor: { role: "of", id: context.user.id }, report });
    if (!row) return reply({ error: "Contexte de signalement indisponible." }, 403);
    const { data, error } = await context.admin.from("daily_quality_actions").insert(row).select("id").single();
    if (error) throw error;
    return reply({ id: data.id }, 201);
  } catch {
    return reply({ error: "Impossible d’enregistrer le signalement. Réessayez plus tard." }, 503);
  }
}

export async function GET(request: Request) {
  try {
    const context = await getDailyOrganisationContext(request, "sessions");
    if (!context.ok) return reply({ error: context.error }, context.status);
    if (context.assisted) return reply({ error: "Connectez-vous directement à votre espace organisme." }, 403);
    const sessionId = new URL(request.url).searchParams.get("session_id") ?? "";
    if (!reportUuid.test(sessionId)) return reply({ error: "Session invalide." }, 400);
    const { data: session, error: sessionError } = await context.admin.from("daily_sessions")
      .select("id").eq("id", sessionId).eq("organisation_id", context.organisationId)
      .neq("status", "archived").maybeSingle();
    if (sessionError) throw sessionError;
    if (!session) return reply({ error: "Session introuvable." }, 404);

    const { data, error } = await context.admin.from("daily_quality_actions")
      .select("id,category,title,observation,event_date,event_source,status")
      .eq("organisation_id", context.organisationId).eq("session_id", session.id)
      .eq("source_type", "session_quality_report").order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return NextResponse.json({ reports: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return reply({ error: "Impossible de charger les signalements. Réessayez plus tard." }, 503);
  }
}
