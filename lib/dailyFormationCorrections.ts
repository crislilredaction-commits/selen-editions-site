export const formationCorrectionKinds = [
  { id: "positioning", label: "Corrigé ou grille du positionnement" },
  { id: "final_assessment", label: "Corrigé ou barème de l’évaluation finale" },
] as const;
export type FormationCorrectionKind = typeof formationCorrectionKinds[number]["id"];
export const formationCorrectionMaxBytes = 2 * 1024 * 1024;

export function isFormationCorrectionKind(value: string | null): value is FormationCorrectionKind {
  return formationCorrectionKinds.some(({ id }) => id === value);
}
