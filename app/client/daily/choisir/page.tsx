"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { assistanceFetch, getStoredAssistanceToken } from "@/components/AgentAssistanceBanner";
import DailyIntentLinks, { type DailyIntentAction } from "@/components/daily/DailyIntentLinks";
import LoadingMascot from "@/components/ui/LoadingMascot";

export default function ChooseDailySpace() {
  const router = useRouter();
  const [actions, setActions] = useState<DailyIntentAction[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [organisation, trainer] = await Promise.all([
          assistanceFetch("/api/client/daily/workspace", { cache: "no-store" }),
          assistanceFetch("/api/client/daily/trainer-profile", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        const assisted = Boolean(getStoredAssistanceToken());
        if (!assisted && organisation.status === 401 && trainer.status === 401) {
          router.replace("/client/login");
          return;
        }
        const trainerData = trainer.ok ? await trainer.json() : null;
        if (cancelled) return;
        const choices: DailyIntentAction[] = [];
        if (organisation.ok) choices.push({ title: "Je gère mon organisme", detail: "Formations, sessions, inscriptions et documents.", href: "/client/daily" });
        if (trainerData?.profile || trainerData?.assistance) choices.push({
          title: trainerData.assistance ? "Consulter les sessions des formateurs" : "J’anime une formation",
          detail: trainerData.assistance ? "Ouvrir la consultation déléguée." : "Mes sessions, mes émargements et mes informations de formateur.",
          href: "/client/daily/formateur",
        });
        if (!choices.length && !assisted && organisation.status < 500 && trainer.status < 500) {
          // L’entrée existante gère les abonnements dont la configuration n’est pas finie.
          router.replace("/client/daily");
          return;
        }
        setError(organisation.status >= 500 || trainer.status >= 500);
        setActions(choices);
      } catch {
        if (!cancelled) {
          setError(true);
          setActions([]);
        }
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [router]);

  if (!actions) return <LoadingMascot message="Selen prépare vos accès…" />;
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 md:px-6 md:py-14">
      <section className="gazette-card p-5 md:p-9" aria-labelledby="daily-choice-title">
        <p className="gazette-label">Selen Daily</p>
        <h1 id="daily-choice-title" className="mt-3 text-3xl font-bold md:text-5xl">Que voulez-vous faire ?</h1>
        <p className="mb-6 mt-3 text-[#5a4031]">Choisissez l’espace dont vous avez besoin aujourd’hui.</p>
        {error && <p role="status" className="mb-4 text-[#8a4b24]">Certains accès n’ont pas pu être vérifiés. Vous pouvez réessayer en rechargeant la page.</p>}
        {actions.length ? <DailyIntentLinks actions={actions} primary /> : !error ? <p>Aucun espace Daily n’est disponible pour ce compte.</p> : null}
        <Link href="/client" className="mt-6 inline-block text-[#8a4b24] underline">Retour à mes autres services</Link>
      </section>
    </main>
  );
}
