import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminSupabase } from "@/lib/server/clientNdaAccess";
import { findUniqueDailyLearnerPortalEnrolment } from "@/lib/server/dailyPortalLearnerIdentity";
import { resolveEnterprisePortalCompany } from "@/lib/daily/enterprisePortalIdentity.mjs";
import { isActivePortalAttendanceToken } from "@/lib/daily/portalAttendanceAccess.mjs";
import { dailyQualityReportRow, parseDailyQualityReport, reportUuid } from "@/lib/server/dailyQualityReport.mjs";

type Params = { params: Promise<{ token: string }> };
const reply = (body: { error?: string; id?: string }, status: number) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unauthorized = () => reply({ error: "Ce portail ne permet pas de signalement pour cette session." }, 403);
const normalized = (value: unknown) => String(value ?? "").trim().toLowerCase();

export async function POST(request: Request, { params }: Params) {
  try {
    const body = await request.json().catch(() => null);
    const report = parseDailyQualityReport(body);
    if (!report) return reply({ error: "Type, titre et description valides requis." }, 400);
    const { token } = await params;
    if (!token || token.length > 200) return unauthorized();

    const admin = getAdminSupabase();
    const { data: access, error: accessError } = await admin.from("daily_portal_access_tokens")
      .select("id,portal_type,session_id,organisation_id,entity_key,entity_email,status,expires_at")
      .eq("token", token).maybeSingle();
    if (accessError) throw accessError;
    if (!access || !["learner", "enterprise", "trainer"].includes(access.portal_type) ||
      !isActivePortalAttendanceToken(access.status, access.expires_at)) return unauthorized();

    const { data: session, error: sessionError } = await admin.from("daily_sessions")
      .select("id,organisation_id,companies,trainer_ids").eq("id", access.session_id).eq("organisation_id", access.organisation_id)
      .neq("status", "archived").maybeSingle();
    if (sessionError) throw sessionError;
    if (!session || (body.sessionId !== undefined && body.sessionId !== session.id)) return unauthorized();

    if (access.portal_type === "learner") {
      const supabase = await createClient();
      const { data: identity, error: identityError } = await supabase.auth.getUser();
      if (identityError || !identity.user?.id || !normalized(identity.user.email)) {
        return reply({ error: "Connectez-vous à votre espace apprenant pour envoyer le signalement." }, 401);
      }
      if (normalized(identity.user.email) !== normalized(access.entity_email)) return unauthorized();
      const { data, error } = await admin.from("daily_session_enrolments")
        .select("id,learner_id,status,daily_learners(id,email,first_name,last_name)")
        .eq("session_id", session.id).eq("organisation_id", session.organisation_id);
      if (error) throw error;
      const enrolment = findUniqueDailyLearnerPortalEnrolment(access, data ?? []);
      if (!enrolment || ["declined", "cancelled", "abandoned"].includes(String(enrolment.status ?? ""))) return unauthorized();
    } else if (access.portal_type === "enterprise") {
      const company = resolveEnterprisePortalCompany(Array.isArray(session.companies) ? session.companies : [], access.entity_email);
      if (company.status !== "ok") return unauthorized();
    } else {
      const key = normalized(access.entity_key);
      const email = normalized(access.entity_email);
      const ids = Array.isArray(session.trainer_ids) ? session.trainer_ids.filter((id: unknown) => typeof id === "string" && reportUuid.test(id)) : [];
      if (!email || ids.length === 0) return unauthorized();
      const { data: profiles, error } = await admin.from("daily_trainer_profiles").select("id,professional_email")
        .eq("organisation_id", session.organisation_id).in("id", ids).not("status", "in", "(rejected,archived)");
      if (error) throw error;
      const canonicalId = key.startsWith("trainer:") ? key.slice("trainer:".length) : "";
      const matches = (profiles ?? []).filter((profile) => normalized(profile.professional_email) === email &&
        (reportUuid.test(canonicalId) ? profile.id === canonicalId : !key || key === email || key === "trainer:" + email));
      if (matches.length !== 1) return unauthorized();
    }

    const row = dailyQualityReportRow({ session, actor: { role: access.portal_type, id: access.id }, report });
    if (!row) return unauthorized();
    const { data, error } = await admin.from("daily_quality_actions").insert(row).select("id").single();
    if (error) throw error;
    return reply({ id: data.id }, 201);
  } catch {
    return reply({ error: "Impossible d’enregistrer le signalement. Réessayez plus tard." }, 503);
  }
}
