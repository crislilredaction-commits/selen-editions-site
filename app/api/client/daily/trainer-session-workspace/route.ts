import { NextResponse } from "next/server";
import { dailyPedagogicalLink } from "@/lib/dailyPedagogicalResource";
import { recordDailyTrainerPersonalSignature } from "@/lib/server/dailyTrainerPersonalSignature";
import { refreshDailyEndEvaluationsChecklist, tryEnsureDailyPosttrainingDocuments } from "@/lib/server/dailyEndEvaluationLifecycle";
import { refreshDailyAttendanceChecklist } from "@/lib/server/dailyAttendanceChecklist";
import { activeDailyEnrolment } from "@/lib/server/dailyEndEvaluations";
import { getAssignedDailyTrainerSession, getDailyTrainerWorkspaceContext } from "@/lib/server/dailyTrainerWorkspaceContext";

const trainerPrivateJson = (body: unknown, init: { status?: number } = {}) =>
  NextResponse.json(body, { ...init, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

const text = (value: unknown) => String(value ?? "").trim();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACQUISITION_OUTCOME: Record<string, string> = { acquis: "achieved", en_cours: "partially_achieved", non_acquis: "not_achieved" };

export async function GET(request: Request) {
  const context = await getDailyTrainerWorkspaceContext();
  if (!context.ok) return trainerPrivateJson({ error: context.error }, { status: context.status });
  const sessionId = new URL(request.url).searchParams.get("session_id") ?? "";
  if (!sessionId) return trainerPrivateJson({ error: "Session requise." }, { status: 400 });
  let session: Awaited<ReturnType<typeof getAssignedDailyTrainerSession>>;
  try { session = await getAssignedDailyTrainerSession(context, sessionId); }
  catch { return trainerPrivateJson({ error: "Impossible de vérifier l’affectation de cette session." }, { status: 500 }); }
  if (!session) return trainerPrivateJson({ error: "Session non affectée à ce formateur." }, { status: 404 });
  const [enrolmentsResult, slotsResult, recordsResult, documentsResult] = await Promise.all([
    context.admin.from("daily_session_enrolments").select("id,learner_id,status,daily_learners(id,first_name,last_name,email)").eq("organisation_id", context.orgId).eq("session_id", sessionId).not("status", "in", "(cancelled,declined,abandoned)"),
    context.admin.from("daily_attendance_slots").select("*").eq("organisation_id", context.orgId).eq("session_id", sessionId).neq("status", "cancelled").order("slot_date").order("starts_at"),
    context.admin.from("daily_attendance_records").select("id,slot_id,enrolment_id,status,signed_at,evidence_metadata").eq("organisation_id", context.orgId).eq("session_id", sessionId),
    context.admin.from("daily_documents").select("id,document_type,logical_name,mime_type,created_at,metadata,enrolment_id,status,version").eq("organisation_id", context.orgId).eq("session_id", sessionId).eq("is_current", true).neq("status", "archived").in("document_type", ["trainer_resource", "attendance_paper_evidence", "learning_assessment_evidence", "positioning_evidence"]).order("created_at", { ascending: false }),
  ]);
  const error = enrolmentsResult.error ?? slotsResult.error ?? recordsResult.error ?? documentsResult.error;
  if (error) return trainerPrivateJson({ error: "Lecture de l’espace formateur temporairement indisponible." }, { status: 503 });
  const enrolments = enrolmentsResult.data ?? [], slots = slotsResult.data ?? [];
  const enrolmentIds = new Set(enrolments.map(row => row.id)), slotIds = new Set(slots.map(row => row.id));
  const records = (recordsResult.data ?? []).filter(row => enrolmentIds.has(row.enrolment_id) && slotIds.has(row.slot_id));
  const {data:signatures,error:signatureError}=await context.admin.from("daily_documents").select("id,signed_at,metadata").eq("organisation_id",context.orgId).eq("session_id",sessionId).eq("document_type","trainer_signature_evidence").eq("status","signed").eq("is_current",true);
  if(signatureError)return trainerPrivateJson({error:"Lecture des signatures temporairement indisponible."},{status:503});
  return trainerPrivateJson({ session, enrolments, slots, records, documents: documentsResult.data ?? [], trainer_signatures:(signatures??[]).filter(doc=>doc.metadata?.trainer_profile_id===context.trainerId) });
}

export async function POST(request: Request) {
  const context = await getDailyTrainerWorkspaceContext();
  if (!context.ok) return NextResponse.json({ error: context.error }, { status: context.status });
  const formData = await request.formData();
  if(formData.get("kind")==="trainer_signature")return recordDailyTrainerPersonalSignature(request,context,formData);
  const sessionId = text(formData.get("session_id"));
  const kind = text(formData.get("kind"));
  const enrolmentId = text(formData.get("enrolment_id")) || null;
  const slotId = text(formData.get("slot_id")) || null;
  const requestId = text(formData.get("request_id"));
  let file = formData.get("file");
  if (!sessionId) return NextResponse.json({ error: "Session requise." }, { status: 400 });
  let session: Awaited<ReturnType<typeof getAssignedDailyTrainerSession>>;
  try { session = await getAssignedDailyTrainerSession(context, sessionId); }
  catch { return NextResponse.json({ error: "Impossible de vérifier l’affectation de cette session." }, { status: 500 }); }
  if (!session) return NextResponse.json({ error: "Session non affectée à ce formateur." }, { status: 404 });
  if (!["resource", "attendance_paper", "external_evaluation", "external_positioning"].includes(kind)) return NextResponse.json({ error: "Type d’import invalide." }, { status: 400 });
  const resourceFormat = kind === "resource" ? text(formData.get("resource_format")) || "file" : "file";
  if (!["file", "link", "text"].includes(resourceFormat)) return NextResponse.json({ error: "Type de ressource invalide." }, { status: 400 });
  let resourceContent: { resource_format: "link"; resource_url: string } | { resource_format: "text"; resource_text: string } | null = null;
  if (resourceFormat !== "file") {
    const title = text(formData.get("title"));
    if (!title || title.length > 150) return NextResponse.json({ error: "Un titre de 150 caractères maximum est requis." }, { status: 400 });
    const content = text(formData.get("resource_content"));
    if (resourceFormat === "link") {
      const url = dailyPedagogicalLink(content);
      if (!url) return NextResponse.json({ error: "Saisissez un lien HTTPS valide." }, { status: 400 });
      resourceContent = { resource_format: "link", resource_url: url };
    } else {
      if (!content || content.length > 8000) return NextResponse.json({ error: "Le texte doit contenir entre 1 et 8 000 caractères." }, { status: 400 });
      resourceContent = { resource_format: "text", resource_text: content };
    }
    file = new File([resourceContent.resource_format === "link" ? resourceContent.resource_url : resourceContent.resource_text],
      resourceFormat === "link" ? "lien.txt" : "ressource.txt", { type: "text/plain" });
  }
  if (!(file instanceof File) || !file.size || file.size > 25 * 1024 * 1024) return NextResponse.json({ error: "Fichier requis, 25 Mo maximum." }, { status: 400 });
  const allowed = ["application/pdf", "image/png", "image/jpeg", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"];
  const proofTypes = ["application/pdf", "image/png", "image/jpeg"];
  const slideTypes = ["application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"];
  if (kind === "resource") allowed.push(...slideTypes);
  if (resourceContent) allowed.push("text/plain");
  if (!(kind === "external_positioning" ? proofTypes : allowed).includes(file.type)) return NextResponse.json({
    error: kind === "resource" ? "Format autorisé : PDF, image, Word ou PowerPoint." :
      kind === "external_positioning" ? "Format autorisé : PDF, PNG ou JPEG." : "Format autorisé : PDF, image ou Word.",
  }, { status: 400 });
  if (kind === "external_evaluation" && !UUID_PATTERN.test(requestId)) return NextResponse.json({ error: "Identifiant de tentative invalide." }, { status: 400 });

  const availableFromRaw = text(formData.get("available_from"));
  const availableFrom = availableFromRaw ? new Date(availableFromRaw) : null;
  if (kind === "resource" && availableFrom && Number.isNaN(availableFrom.getTime())) return NextResponse.json({ error: "Date de mise à disposition invalide." }, { status: 400 });

  let enrolment: { id: string; learner_id: string; status: string } | null = null;
  if (enrolmentId) {
    const { data, error } = await context.admin.from("daily_session_enrolments").select("id,learner_id,status").eq("organisation_id", context.orgId).eq("session_id", sessionId).eq("id", enrolmentId).maybeSingle();
    if (error) return NextResponse.json({ error: "Impossible de vérifier l’inscription de cet apprenant." }, { status: 500 });
    if (!data || !activeDailyEnrolment(data.status)) return NextResponse.json({ error: "Apprenant hors de cette session ou inscription inactive." }, { status: 404 });
    enrolment = data;
  }
  let slot: Record<string, unknown> | null = null;
  if (slotId) {
    const { data, error } = await context.admin.from("daily_attendance_slots").select("id,slot_date,starts_at,ends_at,label,status").eq("organisation_id", context.orgId).eq("session_id", sessionId).eq("id", slotId).maybeSingle();
    if (error) return NextResponse.json({ error: "Impossible de vérifier ce créneau d’émargement." }, { status: 500 });
    if (!data) return NextResponse.json({ error: "Créneau hors de cette session." }, { status: 404 });
    // A cancelled slot must not receive a new attendance proof, even with a valid trainer session.
    if (data.status === "cancelled") return NextResponse.json({ error: "Ce créneau a été annulé : aucun émargement ne peut être enregistré." }, { status: 409 });
    slot = data;
  }
  if (kind === "attendance_paper" && (!enrolment || !slot)) return NextResponse.json({ error: "Apprenant et créneau requis pour une preuve papier." }, { status: 400 });
  if (kind === "external_positioning" && (!enrolment || slotId || session.status === "archived")) {
    return NextResponse.json({ error: "Choisissez un apprenant de cette session non archivée, sans créneau d’émargement." }, { status: 400 });
  }
  if (kind === "external_evaluation" && !enrolment) return NextResponse.json({ error: "Apprenant requis pour une évaluation externe." }, { status: 400 });
  // A paper proof must not replace a signed or validated attendance record.
  // Check before uploading and enforce the same guard on the final update.
  let paperRecord: { id: string; status: string; signed_at: string | null; validated_at: string | null; signature_storage_path: string | null } | null = null;
  if (kind === "attendance_paper") {
    const { data, error } = await context.admin.from("daily_attendance_records")
      .select("id,status,signed_at,validated_at,signature_storage_path")
      .eq("organisation_id", context.orgId).eq("session_id", sessionId)
      .eq("slot_id", slotId).eq("enrolment_id", enrolmentId).maybeSingle();
    if (error) return NextResponse.json({ error: "Impossible de vérifier la preuve de présence existante." }, { status: 500 });
    if (data && (data.status !== "pending" || data.signed_at || data.validated_at || data.signature_storage_path))
      return NextResponse.json({ error: "Cette présence possède déjà une preuve ou une décision. Utilisez le parcours de correction dédié." }, { status: 409 });
    paperRecord = data;
  }

  const note = text(formData.get("comment"));
  const scoreRaw = text(formData.get("score"));
  const score = scoreRaw === "" ? null : Number(scoreRaw);
  const acquisitionLevel = text(formData.get("acquisition_level")) || null;
  if (score !== null && (!Number.isFinite(score) || score < 0 || score > 20)) return NextResponse.json({ error: "La note doit être comprise entre 0 et 20." }, { status: 400 });
  if (acquisitionLevel && !ACQUISITION_OUTCOME[acquisitionLevel]) return NextResponse.json({ error: "Niveau d’acquisition invalide." }, { status: 400 });
  if (kind === "external_evaluation" && !acquisitionLevel) return NextResponse.json({ error: "Niveau d’acquisition requis pour une évaluation externe." }, { status: 400 });

  const documentType = kind === "resource" ? "trainer_resource" : kind === "attendance_paper" ? "attendance_paper_evidence" : kind === "external_positioning" ? "positioning_evidence" : "learning_assessment_evidence";
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === "external_positioning" || slideTypes.includes(file.type)) {
    const prefix = (signature: number[]) => signature.every((byte, index) => byte === bytes[index]);
    const expected: Record<string, number[]> = {
      "application/pdf": [37, 80, 68, 70, 45],
      "image/png": [137, 80, 78, 71, 13, 10, 26, 10],
      "image/jpeg": [255, 216, 255],
      "application/vnd.ms-powerpoint": [208, 207, 17, 224, 161, 177, 26, 225],
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": [80, 75, 3, 4],
    };
    if (!prefix(expected[file.type])) return NextResponse.json({ error: "Le contenu ne correspond pas au format du fichier." }, { status: 400 });
  }
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (kind === "external_evaluation") {
    const { data: replay } = await context.admin.from("daily_documents").select("id,organisation_id,session_id,enrolment_id,document_type,sha256").eq("id", requestId).maybeSingle();
    if (replay) {
      const matches = replay.organisation_id === context.orgId && replay.session_id === sessionId && replay.enrolment_id === enrolmentId && replay.document_type === "learning_assessment_evidence" && replay.sha256 === hash;
      if (!matches) return NextResponse.json({ error: "Cette tentative existe déjà avec un autre contenu." }, { status: 409 });
      const now = new Date().toISOString();
      const { error: assessmentError } = await context.admin.from("daily_learning_assessments").upsert({
        organisation_id: context.orgId, session_id: sessionId, enrolment_id: enrolmentId, outcome: ACQUISITION_OUTCOME[acquisitionLevel!],
        score, score_max: score === null ? null : 20, method: "Évaluation externe formateur", notes: note || null,
        assessed_by: context.user.id, assessed_at: now, updated_at: now,
      }, { onConflict: "session_id,enrolment_id" });
      if (assessmentError) return NextResponse.json({ error: assessmentError.message }, { status: 500 });
      await refreshDailyEndEvaluationsChecklist(context.admin, context.orgId, sessionId);
      await tryEnsureDailyPosttrainingDocuments(context.admin, context.orgId, context.user.id, sessionId);
      return NextResponse.json({ ok: true, document_id: replay.id, replayed: true });
    }
  }

  const documentId = kind === "external_evaluation" ? requestId : crypto.randomUUID();
  const storageName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storagePath = `daily/${context.orgId}/trainer/${context.trainerId}/${sessionId}/${documentType}/${documentId}-${storageName}`;
  const { error: uploadError } = await context.admin.storage.from("documents").upload(storagePath, bytes, { contentType: file.type, upsert: false });
  if (uploadError) return NextResponse.json({ error: uploadError.message }, { status: 500 });

  const metadata = { ...resourceContent, source: "trainer_workspace", trainer_profile_id: context.trainerId, trainer_name: context.trainerName, available_from: kind === "resource" ? (availableFrom?.toISOString() ?? new Date().toISOString()) : null, slot_id: slotId, slot, comment: note || null, score_20: score, acquisition_level: acquisitionLevel };
  const now = new Date().toISOString();
  let document: { id: string } | null = null;
  let documentError: { message: string } | null = null;
  if (kind === "external_evaluation") {
    const result = await context.admin.rpc("daily_replace_learning_assessment_evidence", {
      p_document_id: documentId, p_organisation_id: context.orgId, p_formation_id: session.formation_id, p_session_id: sessionId,
      p_enrolment_id: enrolmentId, p_learner_id: enrolment?.learner_id, p_logical_name: text(formData.get("title")) || file.name,
      p_bucket: "documents", p_storage_path: storagePath, p_mime_type: file.type, p_size_bytes: file.size, p_sha256: hash,
      p_created_by: context.user.id, p_metadata: metadata,
    }).single();
    document = result.data as { id: string } | null;
    documentError = result.error;
  } else {
    const result = await context.admin.from("daily_documents").insert({
      organisation_id: context.orgId, formation_id: session.formation_id, session_id: sessionId, learner_id: enrolment?.learner_id ?? null,
      enrolment_id: enrolmentId, document_type: documentType, linked_object_type: enrolmentId ? "enrolment" : "session", linked_object_id: enrolmentId ?? sessionId,
      version: 1, status:kind==="resource"?"published":"active", published_at: kind === "resource" ? now : null,
      logical_name: text(formData.get("title")) || file.name, bucket: "documents", storage_path: storagePath, mime_type: file.type,
      size_bytes: file.size, sha256: hash, created_by: context.user.id, updated_by: context.user.id, is_current: true, metadata,
    }).select("id").single();
    document = result.data;
    documentError = result.error;
  }
  if (documentError || !document) {
    await context.admin.storage.from("documents").remove([storagePath]);
    return NextResponse.json({ error: documentError?.message ?? "Enregistrement impossible." }, { status: 500 });
  }

  if (kind === "attendance_paper") {
    const patch = { status:"present", signed_at: now, validated_by: context.user.id, validated_at: now, evidence_metadata: { source:"paper_trainer", document_id: document.id, trainer_profile_id: context.trainerId } };
    // Conditional update also protects a signature arriving after the initial read.
    const writeResult = paperRecord
      ? await context.admin.from("daily_attendance_records").update(patch)
        .eq("id", paperRecord.id).eq("organisation_id", context.orgId).eq("session_id", sessionId)
        .eq("slot_id", slotId).eq("enrolment_id", enrolmentId).eq("status", "pending")
        .is("signed_at", null).is("validated_at", null).is("signature_storage_path", null)
        .select("id").maybeSingle()
      : await context.admin.from("daily_attendance_records")
        .insert({ organisation_id: context.orgId, session_id: sessionId, slot_id: slotId, enrolment_id: enrolmentId, ...patch })
        .select("id").single();
    if (writeResult.error || !writeResult.data) {
      // Preserve the uploaded evidence for audit, but never expose an unlinked proof as active.
      // A concurrent signature or a failed attendance write must not leave a current document.
      const reason = writeResult.error ? "attendance_write_failed" : "attendance_conflict";
      const { data: archived, error: archiveError } = await context.admin.from("daily_documents")
        .update({
          status: "archived",
          is_current: false,
          updated_by: context.user.id,
          metadata: { ...metadata, attendance_import_outcome: reason, attendance_import_failed_at: new Date().toISOString() },
        })
        .eq("id", document.id).eq("organisation_id", context.orgId).eq("session_id", sessionId)
        .eq("document_type", "attendance_paper_evidence").select("id").maybeSingle();
      if (archiveError || !archived) {
        console.error("Daily paper attendance: failed to archive an unlinked document", {
          documentId: document.id, organisationId: context.orgId, sessionId, reason, archiveError,
        });
        return NextResponse.json({ error: "Preuve non rattachée : archivage impossible. Une vérification administrative est nécessaire." }, { status: 500 });
      }
      return NextResponse.json({
        error: writeResult.error
          ? "La preuve a été conservée en archive, mais l’émargement n’a pas pu être enregistré."
          : "La présence a été modifiée entre-temps : preuve conservée en archive sans remplacer l’émargement.",
      }, { status: writeResult.error ? 500 : 409 });
    }
    await refreshDailyAttendanceChecklist(context.admin, context.orgId, sessionId);
  }
  if (kind === "external_evaluation") {
    const { error: assessmentError } = await context.admin.from("daily_learning_assessments").upsert({
      organisation_id: context.orgId, session_id: sessionId, enrolment_id: enrolmentId, outcome: ACQUISITION_OUTCOME[acquisitionLevel!],
      score, score_max: score === null ? null : 20, method: "Évaluation externe formateur", notes: note || null,
      assessed_by: context.user.id, assessed_at: now, updated_at: now,
    }, { onConflict: "session_id,enrolment_id" });
    if (assessmentError) return NextResponse.json({ error: assessmentError.message }, { status: 500 });
    await refreshDailyEndEvaluationsChecklist(context.admin, context.orgId, sessionId);
    await tryEnsureDailyPosttrainingDocuments(context.admin, context.orgId, context.user.id, sessionId);
  }
  return NextResponse.json({ ok: true, document_id: document.id });
}
