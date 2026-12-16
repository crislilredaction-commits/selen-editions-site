const parisDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
});

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Never use a later attendance slot as the start of an ongoing session.
 * The canonical first date supplies a lower bound (Paris midnight). The
 * entire activation day is excluded, even if a displayed slot looks later. */
export function canRemindSessionAfterActivation(input: {
  startDate: unknown; endDate: unknown; slotDate: unknown; activatedAt: unknown; now: unknown;
}): boolean {
  const { startDate, endDate, slotDate, activatedAt, now } = input;
  if (!validDate(startDate) || !validDate(endDate) || !validDate(slotDate) ||
    startDate > endDate || slotDate < startDate || slotDate > endDate) return false;
  // Absolute, zoned Postgres timestamps only; an unqualified local time is ambiguous.
  if (typeof activatedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(activatedAt) ||
    !validDate(activatedAt.slice(0, 10))) return false;
  const instant = new Date(activatedAt);
  if (typeof now !== "number" || !Number.isFinite(now) ||
    !Number.isFinite(instant.getTime()) || instant.getTime() > now) return false;
  const parts = parisDate.formatToParts(instant);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return startDate > `${part("year")}-${part("month")}-${part("day")}`;
}
