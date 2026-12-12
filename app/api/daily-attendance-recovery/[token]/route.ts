import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getAdminSupabase } from "@/lib/server/clientNdaAccess";
import {
  DAILY_ATTENDANCE_CONSENT, buildAttendanceProofHash, hashAttendanceSignature,
  hashAttendanceToken, signatureBufferFromDataUrl,
} from "@/lib/server/dailyAttendance";

type Params = { params: Promise<{ token: string }> };
const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const reply = (data: Record<string, unknown>, status = 200) =>
  NextResponse.json(data, { status, headers: privateHeaders });

async function context(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { failure: reply({ error: "Lien indisponible." }, 404) };
  const supabase = await createClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  const actor = auth?.user;
  if (authError || !actor?.id || !actor.email || !actor.email_confirmed_at) {
    return { failure: reply({ error: "Connectez-vous avec votre compte apprenant, puis ouvrez de nouveau ce lien." }, 401) };
  }
  const admin = getAdminSupabase();
  const tokenHash = hashAttendanceToken(token);
  const { data, error } = await admin.rpc("inspect_first_late_attendance_grant", {
    p_token_hash: tokenHash, p_confirmed_email: actor.email,
  }).maybeSingle();
  if (error) return { failure: reply({ error: "Vérification indisponible." }, 503) };
  const slot = data as {
    organisation_id: string; session_id: string; slot_id: string; enrolment_id: string;
    slot_date: string; starts_at: string; ends_at: string;
  } | null;
  if (!slot) return { failure: reply({ error: "Lien indisponible, déjà utilisé ou expiré." }, 404) };
  return { admin, actor, tokenHash, slot, email: actor.email };
}

export async function GET(_request: Request, { params }: Params) {
  const resolved = await context((await params).token);
  if (resolved.failure) return resolved.failure;
  const { slot } = resolved;
  return reply({
    slots: [{ id: slot.slot_id, phase: "closed", date: slot.slot_date, startsAt: slot.starts_at,
      endsAt: slot.ends_at, attendance: [{ status: "pending" }] }],
  });
}

export async function POST(request: Request, { params }: Params) {
  const requestOrigin = request.headers.get("origin");
  if (!requestOrigin || requestOrigin !== new URL(request.url).origin) return reply({ error: "Origine refusée." }, 403);
  const resolved = await context((await params).token);
  if (resolved.failure) return resolved.failure;
  const { admin, actor, email, tokenHash, slot } = resolved;
  const body = await request.json().catch(() => null);
  if (!body || body.consent !== true || body.slot_id !== slot.slot_id ||
      typeof body.signature_data !== "string" || body.signature_data.length > 1_500_000) {
    return reply({ error: "Créneau, consentement ou signature invalide." }, 400);
  }
  const signature = signatureBufferFromDataUrl(body.signature_data);
  if (!signature) return reply({ error: "La signature dessinée est obligatoire." }, 400);

  const signedAt = new Date().toISOString();
  const signatureSha256 = hashAttendanceSignature(signature);
  const ipHeader = (request.headers.get("x-forwarded-for")?.split(",")[0] ?? request.headers.get("x-real-ip") ?? "").trim();
  const ip = isIP(ipHeader) ? ipHeader : null;
  const userAgent = request.headers.get("user-agent")?.slice(0, 1000) ?? null;
  const proofSha256 = buildAttendanceProofHash({
    organisationId: slot.organisation_id, sessionId: slot.session_id, slotId: slot.slot_id,
    enrolmentId: slot.enrolment_id, signedAt, consentText: DAILY_ATTENDANCE_CONSENT,
    signatureSha256, ipAddress: ip, userAgent,
  });
  const path = `daily-attendance/${slot.organisation_id}/${slot.session_id}/${slot.slot_id}/${slot.enrolment_id}/${Date.now()}-${randomUUID()}.png`;
  const storage = admin.storage.from("documents");
  const { error: uploadError } = await storage.upload(path, signature, { contentType: "image/png", upsert: false });
  if (uploadError) return reply({ error: "La preuve n’a pas pu être conservée." }, 503);

  let submitted;
  try {
    submitted = await admin.rpc("submit_first_late_attendance_grant", {
      p_token_hash: tokenHash, p_actor: actor.id, p_confirmed_email: email,
      p_signed_at: signedAt, p_storage_path: path, p_signature_hash: signatureSha256,
      p_proof_hash: proofSha256, p_consent_text: DAILY_ATTENDANCE_CONSENT, p_ip: ip, p_user_agent: userAgent,
    });
  } catch {
    // When the database outcome is unknown, the blob might be referenced.
    // Keep it private for reconciliation; never delete or replay automatically.
    return reply({ error: "Enregistrement à vérifier auprès de l’organisme." }, 503);
  }
  if (submitted.error) return reply({ error: "Enregistrement à vérifier auprès de l’organisme." }, 503);
  if (!submitted.data) {
    await storage.remove([path]);
    return reply({ error: "Le créneau ou le lien a changé. Rechargez la page." }, 409);
  }
  return reply({ ok: true, signedAt, late: true, reviewState: "awaiting_validation", version: 1 });
}
