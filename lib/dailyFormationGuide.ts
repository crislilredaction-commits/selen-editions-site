export function getDailyFormationShareLink(formation?: {
  status?: string | null;
  public_registration_enabled?: boolean;
  public_registration_token?: string | null;
}) {
  const token = formation?.public_registration_token;
  if (!formation?.public_registration_enabled || formation.status === "archived" || !token || !/^[a-zA-Z0-9]{16,64}$/.test(token)) return null;
  return `https://www.selen-editions.fr/i/${token}`;
}

export function readDailyAssessmentGuide(query: string) {
  const params = new URLSearchParams(query);
  const mode = params.get("mode");
  return {
    formationId: params.get("formation") ?? "",
    mode: mode === "external" || mode === "selen_quiz" ? mode : null,
  } as const;
}
