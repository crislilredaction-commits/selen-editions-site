"use client";

import Link from "next/link";
import { DailySessionQualityReport } from "@/components/daily/DailySessionQualityReport";
import { useEffect, useState } from "react";
import LoadingMascot from "@/components/ui/LoadingMascot";
import { assistanceFetch, withAssistanceToken } from "@/components/AgentAssistanceBanner";
import { nextAssignedTrainerSessions, trainerSessionTitle, formatTrainerSessionDate, parisCivilDate, type TrainerDashboardSession } from "@/lib/dailyTrainerDashboard";

type AssistedTrainer = { id:string; display_name?:string|null; professional_email?:string|null; sessions:Array<{id:string;internal_reference?:string|null;start_date?:string|null;end_date?:string|null;title?:string|null;portal_access_id?:string|null}> };

type Dashboard = { name: string; exempt: boolean };
const followup = "/client/daily/formateur/suivi-sessions";

export default function TrainerHome() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [assistedTrainers, setAssistedTrainers] = useState<AssistedTrainer[] | null>(null);
  const [sessions, setSessions] = useState<TrainerDashboardSession[] | null>(null);
  const [error, setError] = useState("");
  const [sessionsError, setSessionsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reportSessionId, setReportSessionId] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    async function load() {
      try {
        const response = await assistanceFetch("/api/client/daily/trainer-profile", options);
        const body = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body.error ?? "Espace formateur indisponible.");
        if (body.assistance) {
          setAssistedTrainers(body.trainers ?? []);
          return;
        }
        if (!body.profile) throw new Error("Aucun profil formateur personnel n’est rattaché à ce compte.");
        setDashboard({ name: body.profile.display_name ?? "", exempt: Boolean(body.annual_review_exempt) });
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Espace formateur indisponible.");
        return;
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
      // Ne pas demander le suivi personnel en mode assistance, ni les détails apprenants ici.
      try {
        const response = await fetch("/api/client/daily/trainer-followup", options);
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(data.sessions)) throw new Error("Impossible de charger vos sessions pour le moment.");
        if (!controller.signal.aborted) setSessions(data.sessions);
      } catch {
        if (!controller.signal.aborted) setSessionsError("Impossible de charger vos sessions pour le moment.");
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  if (loading) return <LoadingMascot message="Selen prépare votre tableau de bord formateur…" />;

  if (assistedTrainers) return (
    <main className="mx-auto max-w-6xl px-4 pb-12 pt-6 md:px-6 md:pt-8">
      <section className="gazette-card p-6 md:p-9">
        <div className="gazette-band" />
        <span className="gazette-label">Selen Daily · Mode assistance Studio</span>
        <h1 className="mt-5 font-['Playfair_Display'] text-4xl font-bold text-[#3e2a1f]">Espace formateur de cet organisme</h1>
        <p className="mt-4 max-w-3xl leading-7 text-[#5a4031]">Choisissez le formateur et la session à consulter. Votre propre profil formateur n’est jamais utilisé dans ce mode. La consultation déléguée reste en lecture seule et journalisée.</p>
      </section>
      {error ? <div className="mt-5 border border-[#8a4b24] bg-[#f8efdf] p-4 text-[#8a4b24]">{error}</div> : null}
      <div className="mt-6 grid gap-5">
        {assistedTrainers.length===0 ? <div className="gazette-card p-6">Aucun formateur affecté à une session active de cet organisme.</div> : assistedTrainers.map(trainer=><section key={trainer.id} className="gazette-card p-5 md:p-7">
          <h2 className="text-2xl font-bold text-[#3e2a1f]">{trainer.display_name||trainer.professional_email||"Formateur"}</h2>
          {trainer.professional_email ? <p className="mt-1 text-sm text-[#6e4a32]">{trainer.professional_email}</p> : null}
          <div className="mt-4 grid gap-2">{trainer.sessions.map(session=>session.portal_access_id ? <a key={session.id} href={withAssistanceToken(`/daily/assistance/portail/${session.portal_access_id}`)} className="border border-[#b28a62]/35 bg-[#fffaf0]/55 px-4 py-3 text-[#3e2a1f] no-underline hover:bg-[#efe3cf]/65"><strong>{session.title||session.internal_reference||"Session"}</strong><span className="ml-2 text-sm text-[#6e4a32]">{session.start_date||""}</span></a> : <div key={session.id} className="border border-[#b28a62]/25 px-4 py-3 text-[#6e4a32]"><strong>{session.title||session.internal_reference||"Session"}</strong> · aucun accès formateur actif pour cette session</div>)}</div>
        </section>)}
      </div>
    </main>
  );

  if (!dashboard) return <main className="mx-auto max-w-4xl p-6"><h1 className="text-3xl font-bold">Tableau de bord formateur</h1><p role="alert" className="mt-4">{error}</p></main>;

  const today = parisCivilDate(new Date());
  const upcoming = nextAssignedTrainerSessions(sessions ?? [], today);
  const current = upcoming.filter((session) => session.start_date && session.start_date <= today);
  return (
    <main className="mx-auto max-w-6xl px-4 pb-12 pt-6 md:px-6 md:pt-8">
      <header className="gazette-card p-5 md:p-8">
        <p className="gazette-label">Selen Daily · J’anime une formation</p>
        <h1 className="mt-3 text-3xl font-bold md:text-5xl">Tableau de bord formateur</h1>
        <p className="mt-3 text-[#5a4031]">{dashboard.name ? `Bonjour ${dashboard.name}. ` : ""}Retrouvez les sessions qui vous sont affectées, vos émargements et le suivi de vos formations.</p>
      </header>

      <section className="gazette-card mt-5 p-5" aria-label="Signalements">
        <DailySessionQualityReport endpoint="/api/client/daily/trainer-quality-reports"
          sessionId={sessions?.length === 1 ? sessions[0].id : reportSessionId}
          sessionOptions={sessions?.length !== 1 ? (sessions ?? []).map(session => ({ id: session.id, label: `${trainerSessionTitle(session)} · ${formatTrainerSessionDate(session.start_date, session.end_date)}` })) : undefined}
          onSelectSession={setReportSessionId} />
      </section>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid content-start gap-5">
          {current.length ? <section className="gazette-card p-5 md:p-7" aria-labelledby="trainer-current-title">
            <h2 id="trainer-current-title" className="text-2xl font-bold">{current.length === 1 ? "Session en cours" : "Sessions en cours"}</h2>
            <div className="mt-4 grid gap-3">{current.map((session) => {
              const detail = `${followup}?session=${encodeURIComponent(session.id)}`;
              return <article key={session.id} className="grid gap-3 border border-[#b28a62]/35 p-4">
                <TrainerLink href={detail} title={trainerSessionTitle(session)} detail={formatTrainerSessionDate(session.start_date, session.end_date)} />
                <TrainerAttendanceProgress sessionId={session.id} />
                <div className="flex flex-wrap gap-x-4">
                  <a className="inline-flex min-h-11 items-center underline" href={`${detail}#fiche-de-suivi`}>Fiche de suivi</a>
                  <a className="inline-flex min-h-11 items-center underline" href={`${detail}#signer-ma-presence`}>Émargements</a>
                  <a className="inline-flex min-h-11 items-center underline" href={`${detail}#positionnement`}>Positionnements</a>
                  <a className="inline-flex min-h-11 items-center underline" href={`${detail}#ressources-et-evaluations`}>Ressources et évaluations</a>
                </div>
              </article>;
            })}</div>
          </section> : null}
          <section className="gazette-card p-5 md:p-7" aria-labelledby="trainer-sessions-title">
            <h2 id="trainer-sessions-title" className="text-2xl font-bold">Mes prochaines sessions</h2>
            {sessionsError ? <p role="alert" className="mt-3 text-[#8a4b24]">{sessionsError}</p> :
              !sessions ? <p role="status" className="mt-3">Chargement de vos sessions…</p> :
                upcoming.length === 0 ? <p className="mt-3">Aucune session à venir avec une date renseignée.</p> :
                  <ul className="mt-4 grid gap-2">
                    {upcoming.slice(0, 3).map((session) => (
                      <li key={session.id}>
                        <TrainerLink href={`${followup}?session=${encodeURIComponent(session.id)}`}
                          title={trainerSessionTitle(session)}
                          detail={formatTrainerSessionDate(session.start_date, session.end_date)} />
                      </li>
                    ))}
                  </ul>}
            <Link href={followup} className="mt-4 inline-flex min-h-11 items-center text-[#8a4b24] underline">Voir toutes mes sessions</Link>
          </section>

          <section className="gazette-card p-5 md:p-7" aria-labelledby="trainer-attendance-action-title">
            <h2 id="trainer-attendance-action-title" className="text-2xl font-bold">Signer ma présence / émargement</h2>
            <p className="mt-2 leading-6 text-[#5a4031]">Choisissez une session et un créneau qui vous sont affectés. Vous signerez uniquement votre propre présence.</p>
            <Link href="/client/daily/formateur/suivi-sessions#signer-ma-presence" className="mt-4 inline-flex min-h-11 items-center border border-[#8a4b24] bg-[#8a4b24] px-4 text-white no-underline hover:bg-[#713c1d]">Accéder à l’émargement</Link>
          </section>
        </div>

        <aside className="grid content-start">
          <section className="gazette-card p-5" aria-labelledby="trainer-quick-actions">
            <h2 id="trainer-quick-actions" className="text-2xl font-bold">Actions rapides</h2>
            <div className="mt-4 grid gap-2">
              <TrainerLink href="/client/daily/formateur/profil" title="Mon profil" detail="Coordonnées, présentation et spécialités" />
              <TrainerLink href="/client/daily/formateur/cv" title="Mon CV" detail="Mettre à jour mon parcours" />
              <TrainerLink href="/client/daily/formateur/certifications" title="Mes certifications" detail="Retrouver mes justificatifs et échéances" />
              {!dashboard.exempt ? <TrainerLink href="/client/daily/formateur/suivi-annuel" title="Mon suivi annuel" detail="Ouvrir mon auto-évaluation" /> : null}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

function TrainerLink({ href, title, detail }: { href: string; title: string; detail: string }) {
  return (
    <Link href={href} className="grid grid-cols-[1fr_auto] items-center gap-3 border border-[#b28a62]/35 bg-[#fffaf0]/55 px-4 py-3 text-[#3e2a1f] no-underline transition hover:bg-[#efe3cf]/65">
      <span>
        <strong className="block">{title}</strong>
        <small className="mt-1 block leading-5 text-[#6e4a32]">{detail}</small>
      </span>
      <span className="text-[#8a4b24]">→</span>
    </Link>
  );
}


function TrainerAttendanceProgress({ sessionId }: { sessionId: string }) {
  type Counts = { trainerSigned: number; trainerExpected: number; learnerSigned: number; learnerExpected: number };
  const [result, setResult] = useState<Counts | "indisponible" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/client/daily/trainer-attendance-progress?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Émargements indisponibles");
        const counts = await response.json();
        if (!controller.signal.aborted) setResult(counts);
      } catch {
        if (!controller.signal.aborted) setResult("indisponible");
      }
    }
    void load();
    return () => controller.abort();
  }, [sessionId]);
  if (!result) return <p role="status">Chargement des émargements…</p>;
  if (result === "indisponible") return <p>Avancement des émargements indisponible.</p>;
  return <p>Créneaux signés : vous {result.trainerSigned}/{result.trainerExpected} · apprenants {result.learnerSigned}/{result.learnerExpected}.</p>;
}
