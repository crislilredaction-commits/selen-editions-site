import { randomUUID } from "crypto";
import { isValidPortalExpiry } from "@/lib/daily/portalAttendanceAccess.mjs";
import { NextResponse } from "next/server";
import { refreshDailyAttendanceChecklist } from "@/lib/server/dailyAttendanceChecklist";
import { getAdminSupabase } from "@/lib/server/clientNdaAccess";
import {
  DAILY_ATTENDANCE_CONSENT,
  attendanceSlotHasStarted,
  buildAttendanceProofHash,
  createAttendanceVerificationCode,
  hashAttendanceEmail,
  hashAttendanceSignature,
  hashAttendanceToken,
  hashAttendanceVerificationCode,
  signatureBufferFromDataUrl,
} from "@/lib/server/dailyAttendance";
import { sendDailyAttendanceVerificationCode } from "@/lib/server/dailyAttendanceEmails";

type Params = { params: Promise<{ token: string }> };
const attendanceJson = (body: unknown, init: { status?: number } = {}) =>
  NextResponse.json(body, { ...init, headers: { "Cache-Control": "private, no-store" } });

function formationTitle(value: unknown) {
  if (Array.isArray(value)) return value[0]?.title ?? "Formation Selen Daily";
  if (value && typeof value === "object" && "title" in value) {
    return String((value as { title?: unknown }).title ?? "Formation Selen Daily");
  }
  return "Formation Selen Daily";
}

async function getAccess(rawToken: string) {
  const admin = getAdminSupabase();
  const { data: access, error } = await admin
    .from("daily_attendance_access_tokens")
    .select("id,organisation_id,session_id,slot_id,enrolment_id,access_type,channel,status,expires_at")
    .eq("token_hash", hashAttendanceToken(rawToken))
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!access) return null;
  return { admin, access };
}

function accessUnavailable(access: { status: string; expires_at: string | null }) {
  // Attendance links always have a deadline: reject null, malformed or impossible dates.
  return access.status !== "active" || !access.expires_at || !isValidPortalExpiry(access.expires_at);
}

async function getIdentity(
  admin: ReturnType<typeof getAdminSupabase>,
  access: { organisation_id: string; session_id: string; enrolment_id?: string | null; access_type: string },
  email?: string,
  allowCompleted = false,
) {
  let enrolment = null;
  if (access.access_type === "individual" && access.enrolment_id) {
    const result = await admin
      .from("daily_session_enrolments")
      .select("id,learner_id,status")
      .eq("organisation_id", access.organisation_id)
      .eq("session_id", access.session_id)
      .eq("id", access.enrolment_id)
      .maybeSingle();
    enrolment = result.data;
  } else {
    const normalizedEmail = String(email ?? "").trim().toLowerCase();
    if (!normalizedEmail) return null;
    const { data: learner } = await admin
      .from("daily_learners")
      .select("id,first_name,last_name,email")
      .eq("organisation_id", access.organisation_id)
      .eq("email", normalizedEmail)
      .maybeSingle();
    if (!learner) return null;
    const { data } = await admin
      .from("daily_session_enrolments")
      .select("id,learner_id,status")
      .eq("organisation_id", access.organisation_id)
      .eq("session_id", access.session_id)
      .eq("learner_id", learner.id)
      .maybeSingle();
    enrolment = data;
  }
  const inactiveStatuses = allowCompleted
    ? ["declined", "cancelled", "abandoned"]
    : ["declined", "cancelled", "abandoned", "completed"];
  if (!enrolment || inactiveStatuses.includes(enrolment.status)) return null;
  const { data: learner } = await admin
    .from("daily_learners")
    .select("id,first_name,last_name,email")
    .eq("organisation_id", access.organisation_id)
    .eq("id", enrolment.learner_id)
    .maybeSingle();
  return learner ? { enrolment, learner } : null;
}

type AttendanceRecord = {
  id?: string;
  status?: string | null;
  signed_at?: string | null;
  signature_storage_path?: string | null;
  signature_sha256?: string | null;
  proof_sha256?: string | null;
  evidence_metadata?: unknown;
  updated_at?: string | null;
};

function lateReview(record: AttendanceRecord | null | undefined) {
  const metadata = record?.evidence_metadata && typeof record.evidence_metadata === "object"
    ? record.evidence_metadata as Record<string, unknown>
    : {};
  const review = metadata.late_review && typeof metadata.late_review === "object"
    ? metadata.late_review as Record<string, unknown>
    : {};
  return { metadata, review };
}

function rejectedCorrection(record: AttendanceRecord | null | undefined) {
  const { metadata, review } = lateReview(record);
  const version = Number(review.version);
  if (record?.status !== "pending" || metadata.late_attendance !== true || review.state !== "rejected" || !Number.isInteger(version) || version < 1) return null;
  return { metadata, review, version, reason: String(review.rejection_reason ?? "").trim() };
}

function isLateAttendanceRecord(record: AttendanceRecord | null | undefined) {
  return lateReview(record).metadata.late_attendance === true;
}

async function getIndividualRecord(
  admin: ReturnType<typeof getAdminSupabase>,
  access: { slot_id: string; enrolment_id?: string | null; access_type: string },
) {
  if (access.access_type !== "individual" || !access.enrolment_id) return null;
  const { data, error } = await admin
    .from("daily_attendance_records")
    .select("id,status,signed_at,signature_storage_path,signature_sha256,proof_sha256,evidence_metadata,updated_at")
    .eq("slot_id", access.slot_id)
    .eq("enrolment_id", access.enrolment_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as AttendanceRecord | null;
}

async function loadSlotAndSession(
  admin: ReturnType<typeof getAdminSupabase>,
  access: { slot_id: string; session_id: string; organisation_id: string },
) {
  const [{ data: slot, error: slotError }, { data: session, error: sessionError }] = await Promise.all([
    admin.from("daily_attendance_slots").select("id,slot_date,starts_at,ends_at,mode,label,status").eq("id", access.slot_id).eq("organisation_id", access.organisation_id).maybeSingle(),
    admin.from("daily_sessions").select("id,internal_reference,modality,status,start_date,end_date,daily_formations(id,title)").eq("id", access.session_id).eq("organisation_id", access.organisation_id).maybeSingle(),
  ]);
  if (slotError || sessionError) throw new Error("Attendance slot or session unavailable");
  return { slot, session };
}

export async function GET(_request: Request, { params }: Params) {
  const { token } = await params;
  const rawToken = String(token ?? "").trim();
  if (!rawToken) return attendanceJson({ error: "Lien invalide." }, { status: 400 });
  try {
    const loaded = await getAccess(rawToken);
    if (!loaded) return attendanceJson({ error: "Lien d'émargement introuvable." }, { status: 404 });
    const { admin, access } = loaded;
    if (accessUnavailable(access)) return attendanceJson({ error: "Ce lien d'émargement n'est plus actif." }, { status: 410 });
    const { slot, session } = await loadSlotAndSession(admin, access);
    const accessRecord = await getIndividualRecord(admin, access);
    const correction = rejectedCorrection(accessRecord);
    if (isLateAttendanceRecord(accessRecord) && !correction) {
      return attendanceJson({ error: "Ce lien de correction n’est plus actif." }, { status: 410 });
    }
    if (!slot || !session || ["cancelled", "archived"].includes(session.status) || slot.status === "cancelled" || (slot.status === "closed" && !correction)) {
      return attendanceJson({ error: "Ce créneau d'émargement n'est plus disponible." }, { status: 410 });
    }
    if (!attendanceSlotHasStarted(slot)) {
      return attendanceJson({ error: "Ce créneau d’émargement ouvrira à son heure réelle de début." }, { status: 425 });
    }
    const identity = access.access_type === "individual" ? await getIdentity(admin, access, undefined, Boolean(correction)) : null;
    let record = accessRecord;
    if (identity) {
      if (!record) {
        const result = await admin.from("daily_attendance_records").select("status,signed_at").eq("slot_id", access.slot_id).eq("enrolment_id", identity.enrolment.id).maybeSingle();
        record = result.data;
      }
    }
    await admin.from("daily_attendance_access_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", access.id);
    return attendanceJson({
      accessType: access.access_type,
      channel: access.channel,
      session: { title: formationTitle(session.daily_formations), reference: session.internal_reference, modality: session.modality, startDate: session.start_date, endDate: session.end_date },
      slot,
      learner: identity?.learner ?? null,
      alreadySigned: record?.status === "present",
      signedAt: record?.signed_at ?? null,
      correction: correction ? { reviewVersion: correction.version, rejectionReason: correction.reason } : null,
      consentText: DAILY_ATTENDANCE_CONSENT,
      requiresEmailCode: access.access_type === "shared",
    });
  } catch {
    return attendanceJson({ error: "Ouverture temporairement indisponible. Réessayez." }, { status: 503 });
  }
}

export async function POST(request: Request, { params }: Params) {
  const { token } = await params;
  const rawToken = String(token ?? "").trim();
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  if (!rawToken) return attendanceJson({ error: "Lien invalide." }, { status: 400 });

  try {
    const loaded = await getAccess(rawToken);
    if (!loaded) return attendanceJson({ error: "Lien d'émargement introuvable." }, { status: 404 });
    const { admin, access } = loaded;
    if (accessUnavailable(access)) return attendanceJson({ error: "Ce lien d'émargement n'est plus actif." }, { status: 410 });
    const { slot, session } = await loadSlotAndSession(admin, access);
    const accessRecord = await getIndividualRecord(admin, access);
    const correctionAtOpen = rejectedCorrection(accessRecord);
    if (isLateAttendanceRecord(accessRecord) && !correctionAtOpen) {
      return attendanceJson({ error: "Ce lien de correction n’est plus actif." }, { status: 410 });
    }
    if (!slot || !session || ["cancelled", "archived"].includes(session.status) || slot.status === "cancelled" || (slot.status === "closed" && !correctionAtOpen)) {
      return attendanceJson({ error: "Ce créneau est fermé." }, { status: 410 });
    }
    if (!attendanceSlotHasStarted(slot)) {
      return attendanceJson({ error: "Ce créneau d’émargement ouvrira à son heure réelle de début." }, { status: 425 });
    }

    if (body.action === "request_code") {
      if (access.access_type !== "shared") return attendanceJson({ error: "Ce lien ne nécessite pas de code." }, { status: 400 });
      const email = String(body.email ?? "").trim().toLowerCase();
      const identity = await getIdentity(admin, access, email);
      if (!identity?.learner.email) return attendanceJson({ error: "Cette adresse ne correspond pas à une inscription active." }, { status: 404 });

      const { data: recent } = await admin
        .from("daily_attendance_verifications")
        .select("created_at")
        .eq("access_token_id", access.id)
        .eq("enrolment_id", identity.enrolment.id)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (recent && Date.now() - new Date(recent.created_at).getTime() < 60_000) {
        return attendanceJson({ error: "Un code vient déjà d'être envoyé. Patientez une minute avant de recommencer." }, { status: 429 });
      }

      await admin
        .from("daily_attendance_verifications")
        .update({ status: "expired" })
        .eq("access_token_id", access.id)
        .eq("enrolment_id", identity.enrolment.id)
        .eq("status", "pending");

      const { code, codeHash } = createAttendanceVerificationCode();
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const { data: verification, error: verificationError } = await admin
        .from("daily_attendance_verifications")
        .insert({
          organisation_id: access.organisation_id,
          session_id: access.session_id,
          slot_id: access.slot_id,
          access_token_id: access.id,
          enrolment_id: identity.enrolment.id,
          email_hash: hashAttendanceEmail(email),
          code_hash: codeHash,
          status: "pending",
          expires_at: expiresAt,
        })
        .select("id")
        .single();
      if (verificationError || !verification) return attendanceJson({ error: "Le code n'a pas pu être préparé." }, { status: 500 });

      const learnerName = `${identity.learner.first_name ?? ""} ${identity.learner.last_name ?? ""}`.trim();
      const sent = await sendDailyAttendanceVerificationCode({
        email: identity.learner.email,
        learnerName,
        formationTitle: formationTitle(session.daily_formations),
        code,
      });
      if (!sent.sent) {
        await admin.from("daily_attendance_verifications").update({ status: "expired" }).eq("id", verification.id);
        return attendanceJson({ error: "Le code n'a pas pu être envoyé. Réessayez dans quelques instants." }, { status: 503 });
      }
      return attendanceJson({ ok: true, verificationId: verification.id, expiresAt });
    }

    if (body.consent !== true) return attendanceJson({ error: "Le consentement est obligatoire." }, { status: 400 });
    const signature = signatureBufferFromDataUrl(String(body.signature_data ?? ""));
    if (!signature) return attendanceJson({ error: "La signature dessinée est obligatoire." }, { status: 400 });

    const identity = await getIdentity(admin, access, String(body.email ?? ""), Boolean(correctionAtOpen));
    if (!identity) return attendanceJson({ error: "Votre inscription n'a pas été retrouvée." }, { status: 404 });

    if (access.access_type === "shared") {
      const verificationId = String(body.verification_id ?? "").trim();
      const code = String(body.code ?? "").trim();
      if (!verificationId || !/^\d{6}$/.test(code)) return attendanceJson({ error: "Saisissez le code à 6 chiffres reçu par e-mail." }, { status: 400 });
      const { data: verification } = await admin
        .from("daily_attendance_verifications")
        .select("id,status,attempts,expires_at,code_hash,email_hash")
        .eq("id", verificationId)
        .eq("access_token_id", access.id)
        .eq("enrolment_id", identity.enrolment.id)
        .maybeSingle();
      if (!verification || verification.status !== "pending" || !verification.expires_at || !isValidPortalExpiry(verification.expires_at)) {
        if (verification?.id && verification.status === "pending") await admin.from("daily_attendance_verifications").update({ status: "expired" }).eq("id", verification.id);
        return attendanceJson({ error: "Ce code a expiré. Demandez-en un nouveau." }, { status: 410 });
      }
      if (verification.email_hash !== hashAttendanceEmail(String(body.email ?? "")) || verification.code_hash !== hashAttendanceVerificationCode(code)) {
        const attempts = Number(verification.attempts ?? 0) + 1;
        await admin.from("daily_attendance_verifications").update({ attempts, status: attempts >= 5 ? "locked" : "pending" }).eq("id", verification.id);
        return attendanceJson({ error: attempts >= 5 ? "Trop de tentatives. Demandez un nouveau code." : "Code incorrect." }, { status: attempts >= 5 ? 429 : 400 });
      }
      await admin.from("daily_attendance_verifications").update({ status: "verified", verified_at: new Date().toISOString() }).eq("id", verification.id);
    }

    const { data: current, error: currentError } = await admin
      .from("daily_attendance_records")
      .select("id,status,signed_at,signature_storage_path,signature_sha256,proof_sha256,evidence_metadata,updated_at")
      .eq("slot_id", access.slot_id)
      .eq("enrolment_id", identity.enrolment.id)
      .maybeSingle();
    if (currentError) return attendanceJson({ error: "Lecture de l’émargement temporairement indisponible." }, { status: 500 });
    const correction = rejectedCorrection(current as AttendanceRecord | null);
    if (correctionAtOpen && (!correction || correction.version !== correctionAtOpen.version)) {
      return attendanceJson({ error: "Cette demande de correction a changé. Utilisez le lien le plus récent." }, { status: 409 });
    }
    if (current?.status === "present") return attendanceJson({ ok: true, alreadySigned: true, signedAt: current.signed_at });

    if (!correction && (current?.signed_at || current?.signature_storage_path)) {
      return attendanceJson({ error: "Une preuve existe déjà pour ce créneau. Vérifiez son état dans votre espace." }, { status: 409 });
    }

    const signedAt = new Date().toISOString();
    const signatureSha256 = hashAttendanceSignature(signature);
    const ipAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
    const userAgent = request.headers.get("user-agent");
    const proofSha256 = buildAttendanceProofHash({
      organisationId: access.organisation_id,
      sessionId: access.session_id,
      slotId: access.slot_id,
      enrolmentId: identity.enrolment.id,
      signedAt,
      consentText: DAILY_ATTENDANCE_CONSENT,
      signatureSha256,
      ipAddress,
      userAgent,
    });
    const storagePath = `daily-attendance/${access.organisation_id}/${access.session_id}/${access.slot_id}/${identity.enrolment.id}/${Date.now()}-${randomUUID()}.png`;
    const { error: uploadError } = await admin.storage.from("documents").upload(storagePath, signature, { contentType: "image/png", upsert: false });
    if (uploadError) return attendanceJson({ error: "La preuve de signature n'a pas pu être conservée." }, { status: 500 });

    if (correction && current?.id && current.updated_at) {
      const previousVersions = Array.isArray(correction.review.versions) ? correction.review.versions : [];
      const version = correction.version + 1;
      const versions = [...previousVersions, {
        version,
        signed_at: signedAt,
        signature_storage_path: storagePath,
        signature_sha256: signatureSha256,
        proof_sha256: proofSha256,
        submitted_at: signedAt,
        submitted_via: "targeted_correction_link",
        attendance_access_token_id: access.id,
        decision: "awaiting_validation",
      }];
      const { data: updated, error: updateError } = await admin
        .from("daily_attendance_records")
        .update({
          status: "pending",
          consent_text: DAILY_ATTENDANCE_CONSENT,
          signature_storage_path: storagePath,
          signature_sha256: signatureSha256,
          proof_sha256: proofSha256,
          signed_at: signedAt,
          ip_address: ipAddress,
          user_agent: userAgent,
          evidence_metadata: {
            ...correction.metadata,
            channel: access.channel,
            access_type: "individual_correction_link",
            late_attendance: true,
            recorded_at: signedAt,
            late_review: {
              state: "awaiting_validation",
              version,
              submitted_at: signedAt,
              submitted_via: "targeted_correction_link",
              rejection_reason: null,
              versions,
            },
          },
          updated_at: signedAt,
        })
        .eq("id", current.id)
        .eq("updated_at", current.updated_at)
        .select("id")
        .maybeSingle();
      if (updateError || !updated) {
        await admin.storage.from("documents").remove([storagePath]);
        return attendanceJson({ error: updateError ? "Enregistrement temporairement indisponible. Réessayez." : "La correction a changé entre-temps. Utilisez le lien le plus récent." }, { status: updateError ? 500 : 409 });
      }
      const { error: revokeError } = await admin
        .from("daily_attendance_access_tokens")
        .update({ status: "revoked", last_used_at: signedAt })
        .eq("organisation_id", access.organisation_id)
        .eq("slot_id", access.slot_id)
        .eq("enrolment_id", identity.enrolment.id)
        .eq("status", "active");
      if (revokeError) {
        console.error("Daily : preuve de correction enregistrée mais révocation du lien impossible", revokeError);
      }
      await refreshDailyAttendanceChecklist(admin, access.organisation_id, access.session_id);
      return attendanceJson({ ok: true, signedAt, submittedForReview: true, reviewState: "awaiting_validation", version });
    }

    const signedRecord = {
      organisation_id: access.organisation_id,
      session_id: access.session_id,
      slot_id: access.slot_id,
      enrolment_id: identity.enrolment.id,
      status: "present",
      consent_text: DAILY_ATTENDANCE_CONSENT,
      signature_storage_path: storagePath,
      signature_sha256: signatureSha256,
      proof_sha256: proofSha256,
      signed_at: signedAt,
      ip_address: ipAddress,
      user_agent: userAgent,
      evidence_metadata: { channel: access.channel, access_type: access.access_type, email_code_verified: access.access_type === "shared" },
      updated_at: signedAt,
    };
    // Two modes may sign the same row at once. Do not overwrite a winner
    // selected after this request's initial read.
    const committed = current?.id && current.updated_at
      ? await admin.from("daily_attendance_records").update(signedRecord).eq("id", current.id)
        .eq("organisation_id", access.organisation_id).eq("session_id", access.session_id)
        .eq("slot_id", access.slot_id).eq("enrolment_id", identity.enrolment.id)
        .eq("updated_at", current.updated_at).is("signed_at", null).is("signature_storage_path", null)
        .select("id").maybeSingle()
      : await admin.from("daily_attendance_records").upsert(signedRecord, { onConflict: "slot_id,enrolment_id", ignoreDuplicates: true })
        .select("id").maybeSingle();
    if (committed.error?.code === "23505" || (!committed.error && !committed.data)) {
      await admin.storage.from("documents").remove([storagePath]).catch(() => {});
      return attendanceJson({ error: "Cet émargement a changé. Rechargez la page pour voir si votre présence est déjà enregistrée." }, { status: 409 });
    }
    if (committed.error) return attendanceJson({ error: "Enregistrement temporairement indisponible. Réessayez." }, { status: 500 });

    await admin.from("daily_attendance_access_tokens").update({ last_used_at: signedAt }).eq("id", access.id);
    await refreshDailyAttendanceChecklist(admin, access.organisation_id, access.session_id);
    return attendanceJson({ ok: true, signedAt });
  } catch {
    return attendanceJson({ error: "Émargement temporairement indisponible. Réessayez." }, { status: 503 });
  }
}
