const labels = new Map([
  ["incident", "Incident"],
  ["difficulty", "Difficulté"],
  ["remark", "Remarque"],
]);
const sources = new Map([
  ["of", "Organisme de formation"],
  ["learner", "Apprenant"],
  ["enterprise", "Entreprise"],
  ["trainer", "Formateur"],
]);

export const reportUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseDailyQualityReport(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (typeof body.kind !== "string" || !labels.has(body.kind)) return null;
  if (typeof body.title !== "string" || typeof body.message !== "string") return null;
  const title = body.title.trim(), message = body.message.trim();
  if (!title || title.length > 120 || !message || message.length > 4000) return null;
  return { kind: body.kind, title, message };
}

export function dailyQualityReportRow({ session, actor, report, now = new Date() }) {
  if (!session?.id || !session.organisation_id || !sources.has(actor?.role) || !actor.id || !labels.has(report?.kind)) return null;
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return {
    organisation_id: session.organisation_id,
    session_id: session.id,
    // Existing register separates incidents/difficulties from improvement suggestions.
    category: report.kind === "remark" ? "improvement" : report.kind,
    source_type: "session_quality_report",
    source_id: actor.id,
    title: report.title,
    observation: report.message,
    event_date: date,
    event_source: sources.get(actor.role),
    status: "open",
    ...(actor.role === "of" ? { created_by: actor.id, updated_by: actor.id } : {}),
  };
}
