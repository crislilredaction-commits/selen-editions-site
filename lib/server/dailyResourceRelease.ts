const parisMinutes = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function parisUtc(local: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const wall = Date.parse(local + ":00.000Z");
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== local) return null;
  const offsets = new Set([-86400000, 0, 86400000].map(delta => {
    const sample = wall + delta;
    return Date.parse(parisMinutes.format(sample).replace(" ", "T") + ":00Z") - sample;
  }));
  const matches = [...offsets].map(offset => wall - offset)
    .filter(instant => parisMinutes.format(instant).replace(" ", "T") === local);
  // A repeated clock time is not a unique instruction; don't publish an hour early by guessing.
  return matches.length === 1 ? matches[0] : null;
}

type SessionDates = { start_date?: string | null; end_date?: string | null };
type Release = { ok: true; availableFrom: string } | { ok: false; error: string };
export function resolveDailyResourceRelease(
  mode: string, manual: string, session: SessionDates | null, now = new Date(),
): Release {
  const ok = (time: number): Release => ({ ok: true, availableFrom: new Date(time).toISOString() });
  if (mode === "custom" || (!mode && manual)) {
    const explicit = !mode && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(manual);
    const wall = explicit ? new Date(explicit[1] + ":00Z") : null;
    const time = explicit && wall && Number.isFinite(wall.getTime()) && wall.toISOString().slice(0, 16) === explicit[1]
      ? Date.parse(manual)
      : parisUtc(manual);
    return time === null || !Number.isFinite(time)
      ? { ok: false, error: "Date ou heure invalide ou ambiguë (heure de Paris)." }
      : ok(time);
  }
  if (!manual && (!mode || mode === "immediate")) return ok(now.getTime());
  if (manual) return { ok: false, error: "Choisissez une date précise ou un moment lié à la session, pas les deux." };
  if (!["before", "first_day", "last_day"].includes(mode)) return { ok: false, error: "Moment de diffusion invalide." };
  const start = parisUtc((session?.start_date ?? "") + "T00:00");
  const end = parisUtc((session?.end_date ?? "") + "T00:00");
  if (start === null || (session?.end_date && (end === null || end < start)) || (mode === "last_day" && end === null))
    return { ok: false, error: "Vérifiez les dates de cette session avant de programmer la diffusion." };
  if (mode === "before") {
    return now.getTime() < start ? ok(now.getTime())
      : { ok: false, error: "La session a déjà commencé. Choisissez un autre moment de diffusion." };
  }
  return ok(mode === "last_day" ? end! : start);
}
