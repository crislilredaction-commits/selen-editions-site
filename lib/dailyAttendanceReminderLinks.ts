const SITE_ORIGIN = "https://www.selen-editions.fr";
const TRAINER_PAGE = "/client/daily/formateur/suivi-sessions";
export const TRAINER_ATTENDANCE_ANCHOR = "signer-ma-presence";
const SESSION_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const PORTAL_TOKEN = /^[a-zA-Z0-9_-]{16,128}$/;

export function dailyTrainerAttendancePath(sessionId: string): string | null {
  return SESSION_ID.test(sessionId)
    ? `${TRAINER_PAGE}?session=${sessionId}#${TRAINER_ATTENDANCE_ANCHOR}`
    : null;
}

/** Destination only: access still requires the existing authenticated portal. */
export function dailyAttendanceReminderUrl(target:
  | { role: "trainer"; sessionId: string }
  | { role: "learner"; portalToken: string },
): string | null {
  if (target.role === "trainer") {
    const path = dailyTrainerAttendancePath(target.sessionId);
    return path ? SITE_ORIGIN + path : null;
  }
  if (!PORTAL_TOKEN.test(target.portalToken)) return null;
  return `${SITE_ORIGIN}/daily/portail/apprenant/${target.portalToken}/presence`;
}

/** Do not silently substitute another session when the requested one is inaccessible. */
export function selectDailyTrainerSession(
  sessions: readonly { id: string }[],
  requestedId: string,
): string | null {
  return requestedId
    ? sessions.find(({ id }) => id === requestedId)?.id ?? null
    : sessions[0]?.id ?? "";
}
