import { randomUUID } from "node:crypto";
import { getAssignedDailyTrainerSession, getDailyTrainerWorkspaceContext } from "@/lib/server/dailyTrainerWorkspaceContext";
import { attendanceParisClock, buildAttendanceProofHash, hashAttendanceSignature, signatureBufferFromDataUrl } from "@/lib/server/dailyAttendance";
import { refreshDailyAttendanceChecklist } from "@/lib/server/dailyAttendanceChecklist";
import { canCollectSharedSignature, DAILY_SHARED_ATTENDANCE_CONSENT, sharedAttendanceSlotIsOpen } from "@/lib/server/dailySharedAttendanceRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const id = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const maxLearners = 150;
const reply = (value: Record<string, unknown>, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => reply({ error: "Feuille temporairement indisponible. Réessayez." }, 503);
const blocked = () => reply({ error: "Ce créneau ou cette inscription ne peut pas être signé ici." }, 409);

async function scope(request: Request, sessionId: string) {
  if (process.env.SELEN_DAILY_SHARED_ATTENDANCE_ENABLED !== "true")
    return { response: reply({ disabled: true }, 404) };
  if (request.headers.has("x-selen-agent-assistance") || new URL(request.url).searchParams.has("assistanceToken"))
    return { response: reply({ error: "Ouvrez la feuille depuis votre propre compte formateur." }, 403) };
  if (!id.test(sessionId)) return { response: reply({ error: "Session introuvable." }, 404) };
  const ctx = await getDailyTrainerWorkspaceContext();
  if (!ctx.ok) return { response: reply({ error: ctx.error }, ctx.status) };
  const session = await getAssignedDailyTrainerSession(ctx, sessionId);
  if (!session || session.status !== "ready") return { response: reply({ error: "Session introuvable." }, 404) };
  const profile = await ctx.admin.from("daily_trainer_profiles").select("user_id,professional_email")
    .eq("organisation_id", ctx.orgId).eq("id", ctx.trainerId).eq("active", true)
    .not("status", "in", "(archived,rejected)").maybeSingle();
  if (profile.error) return { response: unavailable() };
  const linked = profile.data?.user_id === ctx.user.id;
  const verifiedEmail = ctx.user.email_confirmed_at && ctx.user.email?.toLowerCase().trim();
  const matched = profile.data && profile.data.user_id == null && verifiedEmail &&
    profile.data.professional_email?.toLowerCase().trim() === verifiedEmail;
  if (!linked && !matched) return { response: reply({ error: "Compte formateur personnel requis." }, 403) };
  return { ctx };
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("session_id") ?? "";
    const slotId = url.searchParams.get("slot_id");
    const result = await scope(request, sessionId);
    if (!result.ctx) return result.response;
    const { admin, orgId } = result.ctx;
    if (slotId && !id.test(slotId)) return blocked();
    const now = new Date();
    const slots = await admin.from("daily_attendance_slots").select("id,mode,status,slot_date,starts_at,ends_at,label", { count: "exact" })
      .eq("organisation_id", orgId).eq("session_id", sessionId).eq("slot_date", attendanceParisClock(now).date)
      .eq("mode", "presentiel").eq("status", "open").order("starts_at");
    if (slots.error || !slots.data || slots.count !== slots.data.length) return unavailable();
    const open = slots.data.filter(s => sharedAttendanceSlotIsOpen(s, now));
    if (!slotId) return reply({ slots: open.map(({ id, slot_date, starts_at, ends_at, label }) => ({ id, slot_date, starts_at, ends_at, label })) });
    if (!open.some(s => s.id === slotId)) return blocked();

    const [roster, records] = await Promise.all([
      admin.from("daily_session_enrolments").select("id,learner_id,daily_learners(id,organisation_id,first_name,last_name)", { count: "exact" })
        .eq("organisation_id", orgId).eq("session_id", sessionId).eq("status", "confirmed").limit(maxLearners),
      admin.from("daily_attendance_records").select("enrolment_id,status,signed_at,signature_storage_path,validated_at,evidence_metadata", { count: "exact" })
        .eq("organisation_id", orgId).eq("session_id", sessionId).eq("slot_id", slotId).limit(maxLearners),
    ]);
    if (roster.error || !roster.data || roster.count !== roster.data.length || records.error || !records.data ||
      records.count !== records.data.length) return unavailable();
    const map = new Map(records.data.map(record => [record.enrolment_id, record]));
    const people = roster.data.flatMap(({ id, learner_id, daily_learners }) => {
      const row = Array.isArray(daily_learners) ? daily_learners.length === 1 ? daily_learners[0] : null : daily_learners;
      if (!row || row.id !== learner_id || row.organisation_id !== orgId) return [];
      const name = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
      if (!name) return [];
      const record = map.get(id);
      return [{ id, name, signed: record?.status === "present", eligible: canCollectSharedSignature(record) }];
    });
    people.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return reply({ participants: people, consentText: DAILY_SHARED_ATTENDANCE_CONSENT });
  } catch { return unavailable(); }
}

export async function POST(request: Request) {
  try {
    if (request.headers.get("origin") !== new URL(request.url).origin)
      return reply({ error: "Origine de la demande refusée." }, 403);
    const sessionId = new URL(request.url).searchParams.get("session_id") ?? "";
    const result = await scope(request, sessionId);
    if (!result.ctx) return result.response;
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") ||
      Number(request.headers.get("content-length") ?? 0) > 1_500_000)
      return reply({ error: "Signature trop volumineuse ou format invalide." }, 400);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || typeof body.slotId !== "string" || !id.test(body.slotId) ||
      typeof body.enrolmentId !== "string" || !id.test(body.enrolmentId) ||
      body.consent !== true || body.trainerConfirmed !== true || typeof body.signature !== "string")
      return reply({ error: "Créneau, identité et signature personnelle requis." }, 400);
    const signature = signatureBufferFromDataUrl(body.signature);
    if (!signature || signature.length < 64) return reply({ error: "Tracez votre signature." }, 400);

    const { admin, orgId, trainerId, user } = result.ctx;
    const slotId = body.slotId, enrolmentId = body.enrolmentId;
    const [slot, enrolment] = await Promise.all([
      admin.from("daily_attendance_slots").select("id,mode,status,slot_date,starts_at,ends_at")
        .eq("organisation_id", orgId).eq("session_id", sessionId).eq("id", slotId).maybeSingle(),
      admin.from("daily_session_enrolments").select("id").eq("organisation_id", orgId)
        .eq("session_id", sessionId).eq("status", "confirmed").eq("id", enrolmentId).maybeSingle(),
    ]);
    if (slot.error || enrolment.error) return unavailable();
    if (!slot.data || !sharedAttendanceSlotIsOpen(slot.data) || !enrolment.data) return blocked();

    const signedAt = new Date().toISOString();
    const signatureSha256 = hashAttendanceSignature(signature);
    const proofSha256 = buildAttendanceProofHash({ organisationId: orgId, sessionId, slotId, enrolmentId,
      signedAt, consentText: DAILY_SHARED_ATTENDANCE_CONSENT, signatureSha256 });
    const objectId = randomUUID();
    const path = `daily/${orgId}/attendance/${sessionId}/${slotId}/${enrolmentId}/${objectId}.png`;
    const bucket = admin.storage.from("documents");
    const upload = await bucket.upload(path, signature, { contentType: "image/png", upsert: false });
    if (upload.error) return unavailable();

    const saved = await admin.rpc("daily_record_supervised_attendance", {
      p_org: orgId, p_session: sessionId, p_slot: slotId, p_enrolment: enrolmentId,
      p_trainer: trainerId, p_actor: user.id, p_actor_email: user.email_confirmed_at ? user.email ?? null : null,
      p_object: objectId, p_signature: signatureSha256, p_proof: proofSha256,
      p_signed_at: signedAt, p_consent: DAILY_SHARED_ATTENDANCE_CONSENT,
    });
    if (saved.error) {
      // A transport error may hide a committed write. Never delete its proof
      // unless the DB explicitly refused the transaction or reports a conflict.
      if (["22023", "42501", "23505", "PGRST202"].includes(saved.error.code)) await bucket.remove([path]).catch(() => {});
      return ["22023", "42501", "23505"].includes(saved.error.code) ? blocked() : unavailable();
    }
    if (saved.data !== "saved") {
      if (saved.data === "unavailable") await bucket.remove([path]).catch(() => {});
      return saved.data === "unavailable" ? blocked() : unavailable();
    }
    await refreshDailyAttendanceChecklist(admin, orgId, sessionId).catch(() => {});
    return reply({ ok: true });
  } catch { return unavailable(); }
}
