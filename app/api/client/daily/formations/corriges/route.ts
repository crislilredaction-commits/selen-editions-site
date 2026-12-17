import { NextResponse } from "next/server";
import { getAssistanceTokenFromRequest } from "@/lib/server/agentAssistance";
import { getDailyOrganisationContext } from "@/lib/server/dailyOrganisationContext";
import { formationCorrectionMaxBytes, isFormationCorrectionKind } from "@/lib/dailyFormationCorrections";

const TABLE = "daily_private_formation_corrections";
const HEADERS = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: HEADERS });
}
function apiError(message: string, status: number) {
  return json({ error: message }, status);
}

async function scope(req: Request) {
  if (getAssistanceTokenFromRequest(req)) return { failure: apiError("Utilisez votre accès personnel à la gestion des formations.", 403) } as const;
  const url = new URL(req.url);
  const context = await getDailyOrganisationContext(req, "trainings");
  if (!context.ok) return { failure: apiError(context.error, context.status) } as const;
  if (context.assisted) return { failure: apiError("Accès délégué indisponible pour les corrigés.", 403) } as const;

  const formationId = url.searchParams.get("formation") ?? "";
  const kind = url.searchParams.get("kind");
  if (!UUID.test(formationId) || (kind !== null && !isFormationCorrectionKind(kind))) {
    return { failure: apiError("Formation ou type de corrigé invalide.", 400) } as const;
  }

  const { data: formation, error } = await context.admin.from("daily_formations")
    .select("id").eq("organisation_id", context.organisationId).eq("id", formationId)
    .neq("status", "archived").maybeSingle();
  if (error) return { failure: apiError("Impossible de vérifier la formation.", 503) } as const;
  if (!formation) return { failure: apiError("Formation introuvable.", 404) } as const;

  return { context, formationId, kind: isFormationCorrectionKind(kind) ? kind : null } as const;
}

export async function GET(req: Request) {
  const resolved = await scope(req);
  if (resolved.failure) return resolved.failure;
  const { context, formationId, kind } = resolved;

  if (!kind) {
    const { data, error } = await context.admin.from(TABLE).select("kind,updated_at")
      .eq("organisation_id", context.organisationId).eq("formation_id", formationId);
    return error ? apiError("Les corrigés ne peuvent pas être consultés pour le moment.", 503)
      : json({ corrections: (data ?? []).map(({ kind: slot, updated_at }) => ({ kind: slot, updated_at })) });
  }

  const { data, error } = await context.admin.from(TABLE).select("pdf")
    .eq("organisation_id", context.organisationId).eq("formation_id", formationId).eq("kind", kind).maybeSingle();
  if (error) return apiError("Téléchargement temporairement indisponible.", 503);
  if (!data) return apiError("Aucun corrigé déposé.", 404);
  const value = typeof data.pdf === "string" ? /^\\x((?:[0-9a-f]{2})+)$/i.exec(data.pdf)?.[1] : null;
  if (!value) return apiError("Fichier indisponible.", 503);
  return new Response(new Uint8Array(Buffer.from(value, "hex")), {
    headers: {
      ...HEADERS,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="corrige-${kind === "positioning" ? "positionnement" : "evaluation-finale"}.pdf"`,
    },
  });
}

async function readPdf(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > formationCorrectionMaxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function PUT(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin) return apiError("Origine refusée.", 403);
  const resolved = await scope(req);
  if (resolved.failure) return resolved.failure;
  const { context, formationId, kind } = resolved;
  if (!kind) return apiError("Choisissez le type de corrigé.", 400);
  if (req.headers.get("content-type") !== "application/pdf") return apiError("Choisissez un fichier PDF.", 415);
  if (Number(req.headers.get("content-length")) > formationCorrectionMaxBytes) return apiError("Le PDF doit faire 2 Mo maximum.", 413);

  let pdf: Buffer | null;
  try { pdf = await readPdf(req); } catch { return apiError("Impossible de lire le fichier transmis.", 400); }
  if (!pdf) return apiError("Le PDF doit faire 2 Mo maximum.", 413);
  if (pdf.length < 8 || pdf.subarray(0, 5).toString("ascii") !== "%PDF-") return apiError("Le fichier transmis n’est pas un PDF.", 415);

  const updatedAt = new Date().toISOString();
  const { error } = await context.admin.from(TABLE).upsert({
    organisation_id: context.organisationId,
    formation_id: formationId,
    kind,
    pdf: "\\x" + pdf.toString("hex"),
    updated_by: context.user.id,
    updated_at: updatedAt,
  }, { onConflict: "organisation_id,formation_id,kind" });
  if (error) return apiError("Le corrigé n’a pas pu être enregistré.", 503);
  return json({ kind, updated_at: updatedAt });
}
