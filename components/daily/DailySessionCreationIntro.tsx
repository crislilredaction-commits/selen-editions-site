"use client";

import Link from "next/link";
import { useState } from "react";
import { getDailyFormationShareLink } from "@/lib/dailyFormationGuide";

type Formation = {
  id: string;
  title: string;
  status: string;
  public_registration_enabled?: boolean;
  public_registration_token?: string | null;
};

const button = "inline-flex min-h-11 items-center border border-[#b28a62]/55 bg-[#fffdf8] px-4 py-2 font-semibold text-[#6e431f] no-underline hover:bg-[#efe3cf]";

export default function DailySessionCreationIntro({ formation }: { formation?: Formation }) {
  const [copyStatus, setCopyStatus] = useState("");
  const publicLink = getDailyFormationShareLink(formation);

  async function copy() {
    if (!publicLink) return;
    try {
      await navigator.clipboard.writeText(publicLink);
      setCopyStatus("Lien copié.");
    } catch {
      setCopyStatus("Copie automatique indisponible. Sélectionnez l’adresse affichée pour la copier.");
    }
  }

  return (
    <section className="gazette-card mb-5 grid gap-5 p-4 md:p-6" aria-labelledby="first-session-title">
      <header>
        <p className="gazette-label">Création d’une formation · Étape 2 sur 2</p>
        <h1 id="first-session-title" className="mt-2 text-3xl font-bold">Planifiez votre première session</h1>
        {formation ? <p className="mt-2">La formation <strong>{formation.title}</strong> est enregistrée. Vous pouvez planifier une session maintenant ou revenir plus tard.</p> :
          <p className="mt-2">Vérifiez que la formation est disponible dans votre catalogue avant de poursuivre.</p>}
      </header>

      {publicLink ? (
        <section className="grid gap-3 border border-[#b28a62]/45 bg-[#fffaf0]/75 p-4" aria-labelledby="first-session-share-title">
          <h2 id="first-session-share-title" className="text-xl font-bold">Votre lien de candidature</h2>
          <p>Ajoutez ce lien sur le site de votre organisme ou transmettez-le directement aux personnes intéressées.</p>
          <p>Elles pourront choisir une session ouverte si vous en proposez, ou déposer une demande sans date. Le lien leur permet de remplir leur dossier et leur positionnement, puis de transmettre les justificatifs de prérequis, le cas échéant. Le dépôt ne valide pas l’inscription.</p>
          <a className="break-all text-[#8a4b24] underline" href={publicLink} target="_blank" rel="noopener noreferrer">{publicLink}</a>
          <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} onClick={() => void copy()}>Copier le lien de candidature</button><span role="status">{copyStatus}</span></div>
        </section>
      ) : formation ? <p>Le partage du lien de candidature n’est pas disponible pour cette formation.</p> : null}

      {formation ? (
        <section className="grid gap-2" aria-labelledby="first-session-assessment-title">
          <h2 id="first-session-assessment-title" className="text-xl font-bold">Comment évaluerez-vous les acquis ?</h2>
          <p>Dans Selen, indiquez les bonnes réponses pour les questions à choix. Pour une évaluation hors Selen, préparez aussi le corrigé ou le barème à conserver côté organisme.</p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/client/daily/formations/evaluation?formation=${encodeURIComponent(formation.id)}&mode=selen_quiz`} className={button}>Saisir mon évaluation théorique</Link>
            <Link href={`/client/daily/formations/evaluation?formation=${encodeURIComponent(formation.id)}&mode=external`} className={button}>J’importerai mes documents en fin de session</Link>
          </div>
          <div className="grid gap-2 border border-[#b28a62]/45 bg-[#fffaf0]/75 p-4">
            <h3 className="text-lg font-bold">Deux corrigés privés</h3>
            <p>Ajoutez le corrigé du positionnement et celui de l’évaluation finale séparément. Ces fichiers restent réservés aux personnes autorisées à gérer la formation, sans être envoyés aux candidats ni aux stagiaires.</p>
            <div><Link href={`/client/daily/formations/evaluation?formation=${encodeURIComponent(formation.id)}#corriges-prives`} className={button}>Déposer les deux corrigés privés</Link></div>
          </div>
        </section>
      ) : null}

      <Link href="/client/daily/formations" className="w-fit text-[#8a4b24] underline">Créer la session plus tard</Link>
    </section>
  );
}
