export const dailyChoicePath = "/client/daily/choisir";

export const dailyMainActions = [
  { title: "Créer une formation", detail: "Ajouter une formation à mon catalogue.", href: "/client/daily/formations/new" },
  { title: "Créer une session", detail: "Choisir la formation, ses dates et ses horaires.", href: "/client/daily/sessions/new" },
  { title: "Consulter mes sessions", detail: "Retrouver mon planning et mes dossiers de session.", href: "/client/daily/sessions?vue=liste" },
  { title: "Inscrire un bénéficiaire", detail: "Inscrire une personne à une session.", href: "/client/daily/apprenants?vue=individuelle" },
  { title: "Inscrire des salariés d’une entreprise", detail: "Inscrire plusieurs salariés à la même session.", href: "/client/daily/apprenants?vue=entreprise" },
  { title: "Récupérer un dossier papier", detail: "Préparer un dossier de formation à imprimer.", href: "/client/daily/generateur-documents" },
  { title: "Consulter mes modèles", detail: "Retrouver les modèles de documents de mon organisme.", href: "/client/daily/modeles-documents" },
] as const;

export function dailyLearnerView(value: string | null) {
  switch (value) {
    case "individuelle": return { individual: true, company: false, directory: false };
    case "entreprise": return { individual: false, company: true, directory: false };
    case "repertoire": return { individual: false, company: false, directory: true };
    default: return { individual: true, company: true, directory: true };
  }
}
