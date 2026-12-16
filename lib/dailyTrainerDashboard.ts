type Formation = { title?: string | null };
export type TrainerDashboardSession = {
  id: string;
  status?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  internal_reference?: string | null;
  daily_formations?: Formation | Formation[] | null;
};

export function parisCivilDate(now: Date) {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-");
}

function civilDate(value?: string | null): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export function nextAssignedTrainerSessions(sessions: TrainerDashboardSession[], today: string) {
  return sessions.filter(session => {
    const start = session.start_date;
    if (!civilDate(start) || ["archived", "cancelled", "closed", "completed"].includes(session.status ?? "")) return false;
    const end = civilDate(session.end_date) && session.end_date >= start ? session.end_date : start;
    return end >= today;
  }).sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)) || a.id.localeCompare(b.id));
}

export function trainerSessionTitle(session: TrainerDashboardSession) {
  const formation = Array.isArray(session.daily_formations) ? session.daily_formations[0] : session.daily_formations;
  return formation?.title || session.internal_reference || "Session de formation";
}

export function formatTrainerSessionDate(start?: string | null, end?: string | null) {
  if (!civilDate(start)) return "Date à préciser";
  const format = (value: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
  return civilDate(end) && end > start ? `Du ${format(start)} au ${format(end)}` : format(start);
}
