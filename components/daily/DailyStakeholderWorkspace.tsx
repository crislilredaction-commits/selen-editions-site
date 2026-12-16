"use client";

import { DailySessionQualityReport } from "@/components/daily/DailySessionQualityReport";
import DailyTrainerResourceDetails from "@/components/daily/DailyTrainerResourceDetails";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { normalizePortalRole, PORTAL_ROLE_CONFIG } from "@/lib/daily/portalRoleConfig";

type Json = Record<string, any>;
type Props = { role: string; token: string };
type PortalAction = { label: string; detail: string; href: string };

const text = (value: unknown) => String(value ?? "").trim();
const positioningDone = (value: unknown) => ["completed", "validated", "done"].includes(text(value));
const docLabel = (doc: Json) =>
  doc.document_type === "convocation" ? "Ma convocation" :
  doc.document_type === "registration_positioning" ? "Mon dossier d'inscription / positionnement" :
  doc.document_type === "training_program" ? "Programme de formation" :
  doc.document_type === "completion_certificate" ? "Certificat de réalisation" :
  doc.document_type === "personal_attendance_summary" ? "Mon relevé de présence" :
  doc.logical_name || "Document";

function phase(session: Json | undefined) {
  const now = Date.now();
  const start = session?.start_date ? new Date(`${session.start_date}T00:00:00`).getTime() : Number.NaN;
  const end = session?.end_date ? new Date(`${session.end_date}T23:59:59`).getTime() : Number.NaN;
  if (Number.isFinite(start) && now < start) return "before";
  if (Number.isFinite(end) && now > end) return "after";
  return "during";
}

export default function DailyStakeholderWorkspace({ role, token }: Props) {
  const normalizedRole = normalizePortalRole(role);
  const [data, setData] = useState<Json | null>(null);
  const [resources, setResources] = useState<Json[]>([]);
  const [followup, setFollowup] = useState<Json[]>([]);
  const [resourcesError, setResourcesError] = useState("");
  const [followupError, setFollowupError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [followupRequestId, setFollowupRequestId] = useState(() => crypto.randomUUID());

  async function reload(signal?: AbortSignal) {
    setLoading(true);
    setError("");
    setData(null);
    setResources([]);
    setFollowup([]);
    setResourcesError("");
    setFollowupError("");
    try {
      const requests = [
        fetch(`/api/daily-portal/${token}`, { cache: "no-store", signal }),
        fetch(`/api/daily-portal/${token}/resources`, { cache: "no-store", signal }).catch(() => ({ ok: false, json: async () => ({}) })),
      ];
      if (normalizedRole === "trainer") requests.push(fetch(`/api/daily-portal/${token}/followup`, { cache: "no-store", signal }).catch(() => ({ ok: false, json: async () => ({}) })));
      const responses = await Promise.all(requests);
      const payloads = await Promise.all(responses.map((response) => response.json().catch(() => ({}))));
      if (signal?.aborted) return;
      if (!responses[0].ok) throw new Error(payloads[0].error ?? "Portail indisponible.");
      if (payloads[0]?.access?.portalType !== normalizedRole) throw new Error("Ce lien ne correspond pas à cet espace.");
      setData(payloads[0]);
      if (responses[1].ok) setResources(payloads[1].documents ?? []);
      else setResourcesError("Les documents sont temporairement indisponibles. Réessayez dans quelques instants.");
      if (normalizedRole === "trainer") {
        if (responses[2]?.ok) setFollowup(payloads[2].entries ?? []);
        else setFollowupError("Le suivi de session est temporairement indisponible.");
      }
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : "Portail indisponible.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [token, normalizedRole]);

  const config = normalizedRole ? PORTAL_ROLE_CONFIG[normalizedRole] : null;
  const formation = data?.session?.daily_formations;
  const participants = data?.participants ?? [];
  const participantProgress = data?.participantProgress ?? [];
  const currentPhase = phase(data?.session);
  const isLearner = normalizedRole === "learner";
  const publicProgramPdfUrl = isLearner && currentPhase === "before" && data?.access?.portalType === "learner" ? data.publicProgramPdfUrl : undefined;
  const isEnterprise = normalizedRole === "enterprise";

  const learnerActions = useMemo(() => {
    if (normalizedRole !== "learner" || !data) return [];
    const actions: { label: string; detail: string; href?: string; status: "todo" | "done" | "info" }[] = [];
    const positioning = text(data.enrolment?.positioning_status);
    if (currentPhase !== "after") {
      actions.push(positioningDone(positioning)
        ? { label: "Positionnement", detail: "Votre positionnement est enregistré.", status: "done" }
        : { label: "Positionnement", detail: "Répondez au questionnaire avant la formation ou, si nécessaire, au tout début de la session.", href: `/daily/portail/${role}/${token}/positionnement`, status: "todo" });
    }
    const convocation = resources.find((doc) => doc.document_type === "convocation");
    if (currentPhase === "before") {
      actions.push(convocation
        ? { label: "Consulter ma convocation", detail: "Vérifiez les dates, horaires et modalités pratiques.", href: `/api/daily-portal/${token}/document?id=${convocation.id}`, status: "todo" }
        : { label: "Convocation", detail: resourcesError ? "Vérification des documents temporairement indisponible." : "Elle n'est pas encore disponible dans votre espace.", status: "info" });
    }
    if (currentPhase === "after") actions.push({ label: "Mon évaluation", detail: "Complétez votre évaluation de fin de formation.", href: `/daily/portail/${role}/${token}/evaluation`, status: "todo" });
    actions.push({ label: "Réclamation / suggestion", detail: "Signalez une difficulté ou transmettez une suggestion à tout moment.", href: `/daily/portail/${role}/${token}/feedback`, status: "info" });
    return actions;
  }, [normalizedRole, data, resources, resourcesError, currentPhase, role, token]);

  const genericActions = useMemo<PortalAction[]>(() => {
    if (!normalizedRole || normalizedRole === "learner") return [];
    if (normalizedRole === "enterprise") {
      return [
        { label: "Satisfaction commanditaire", detail: "Partagez votre retour sur la formation et son impact pour votre organisation.", href: `/daily/portail/${role}/${token}/satisfaction` },
        { label: "Réclamation / suggestion", detail: "Signalez une difficulté ou proposez une amélioration à l'organisme de formation.", href: `/daily/portail/${role}/${token}/feedback` },
      ];
    }
    return [
      { label: "Satisfaction formateur", detail: "Complétez votre retour de fin de session.", href: `/daily/portail/${role}/${token}/satisfaction` },
      { label: "Réclamation / suggestion", detail: "Signalez une difficulté ou transmettez une suggestion.", href: `/daily/portail/${role}/${token}/feedback` },
    ];
  }, [normalizedRole, role, token]);

  async function addFollowup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const response = await fetch(`/api/daily-portal/${token}/followup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...Object.fromEntries(form.entries()), request_id: followupRequestId }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return setError(payload.error ?? "Enregistrement impossible.");
    event.currentTarget.reset();
    setFollowupRequestId(crypto.randomUUID());
    await reload();
    setMessage("Le suivi de session a été enregistré.");
    if (payload.checklist_synced === false) setFollowupError(payload.warning ?? "Les tâches de session ne sont pas encore synchronisées.");
  }

  if (!normalizedRole || !config) return <main style={s.page}><p style={s.error}>Rôle de portail invalide.</p></main>;

  const polished = isLearner || isEnterprise;
  const phaseLabel = currentPhase === "before" ? "Avant la formation" : currentPhase === "after" ? "Après la formation" : "Formation en cours";

  return <main style={s.page}>
    <header style={{ ...s.hero, ...(polished ? s.polishedHero : {}), ...(isEnterprise ? s.enterpriseHero : {}) }}>
      <span style={s.kicker}>Selen Daily · Espace {config.label}</span>
      <h1 style={s.title}>{formation?.title ?? data?.access?.entityName ?? "Selen Daily"}</h1>
      <p style={s.lead}>{data?.access?.entityName ? `Bonjour ${data.access.entityName}. ` : ""}{isEnterprise ? "Suivez la session, vos participants et les documents qui concernent votre organisation depuis un espace unique." : "Retrouvez ici uniquement les informations et actions qui vous concernent. Votre session, vos documents et vos prochaines étapes restent regroupés au même endroit."}</p>
    </header>

    {loading ? <p>Ouverture de votre espace…</p> : null}
    {error ? <p role="alert" style={s.error}>{error}</p> : null}
    {resourcesError ? <p role="alert" style={s.error}>{resourcesError}</p> : null}
    {followupError ? <p role="alert" style={s.error}>{followupError}</p> : null}
    {message ? <p style={s.success}>{message}</p> : null}

    {data ? <div style={s.grid}>
      <div style={{ ...s.card, ...s.fullWidth }}>
        <DailySessionQualityReport endpoint={`/api/daily-portal/${encodeURIComponent(token)}/quality-reports`} />
      </div>

      {polished ? <section style={s.phaseCard} aria-label="Avancement de la formation">
        <div style={s.phaseLine}>
          <span style={{ ...s.phaseStep, ...(currentPhase === "before" ? s.phaseStepActive : {}) }}><small>1</small>Avant la formation</span>
          <span style={{ ...s.phaseStep, ...(currentPhase === "during" ? s.phaseStepActive : {}) }}><small>2</small>Formation en cours</span>
          <span style={{ ...s.phaseStep, ...(currentPhase === "after" ? s.phaseStepActive : {}) }}><small>3</small>Après la formation</span>
        </div>
      </section> : null}

      <section style={{ ...s.card, ...(polished ? s.polishedCard : {}) }}>
        <div style={s.cardHead}>
          <div><span style={polished ? s.sectionKicker : undefined}>{isEnterprise ? "Repères" : isLearner ? "Votre parcours" : ""}</span><h2 style={s.h2}>Ma session</h2></div>
          {polished ? <span style={s.badge}>{phaseLabel}</span> : null}
        </div>
        <div style={polished ? s.sessionFacts : undefined}>
          <p><strong>Dates :</strong> {text(data.session?.start_date) || "à préciser"}{data.session?.end_date ? ` → ${data.session.end_date}` : ""}</p>
          <p><strong>Lieu :</strong> {text(data.session?.location_address) || text(data.session?.remote_url) || "à préciser"}</p>
          {formation?.global_objective ? <p><strong>Objectif :</strong> {formation.global_objective}</p> : null}
        </div>
      </section>

      {isLearner ? <section style={{ ...s.card, ...s.polishedCard, ...s.fullWidth }}>
        <div><span style={s.sectionKicker}>Priorités</span><h2 style={s.h2}>À faire maintenant</h2><p style={s.muted}>Les actions utiles apparaissent au bon moment, selon l’avancement réel de votre session.</p></div>
        <div style={s.actionGrid}>{learnerActions.map((action) => <article key={action.label} style={{ ...s.actionCard, ...(action.status === "done" ? s.actionDone : action.status === "todo" ? s.actionTodo : s.actionInfo) }}><div><strong>{action.label}</strong><p style={s.muted}>{action.detail}</p></div>{action.href ? <a style={s.buttonLink} href={action.href} target={action.href.startsWith("/api/") ? "_blank" : undefined} rel={action.href.startsWith("/api/") ? "noreferrer" : undefined}>Ouvrir</a> : <span style={action.status === "done" ? s.done : s.info}>{action.status === "done" ? "Fait" : action.status === "todo" ? "À faire" : "Information"}</span>}</article>)}</div>
      </section> : null}

      {normalizedRole === "trainer" ? <section style={{ ...s.card, ...s.fullWidth }}>
        <h2 style={s.h2}>Positionnement des participants</h2><p style={s.muted}>Vérifiez avant le démarrage que chaque apprenant a réalisé son positionnement.</p>
        <div style={s.stack}>{participantProgress.length ? participantProgress.map((p: Json) => <div key={p.id} style={s.participantRow}><div><strong>{[p.firstName, p.lastName].filter(Boolean).join(" ") || p.email || "Participant"}</strong>{p.email ? <p style={s.muted}>{p.email}</p> : null}</div><span style={positioningDone(p.positioningStatus) ? s.done : s.todo}>{positioningDone(p.positioningStatus) ? "Réalisé" : "À faire"}</span></div>) : <p style={s.muted}>Aucun apprenant inscrit pour le moment.</p>}</div>
      </section> : normalizedRole !== "learner" ? <section style={{ ...s.card, ...(isEnterprise ? s.polishedCard : {}) }}>
        <div>{isEnterprise ? <span style={s.sectionKicker}>Personnes concernées</span> : null}<h2 style={s.h2}>Participants</h2>{isEnterprise ? <p style={s.muted}>Les participants rattachés à votre organisation et à cette session apparaissent ici.</p> : null}</div>
        {participants.length ? <div style={s.participantList}>{participants.map((p: Json, index: number) => <div key={p.id ?? index} style={isEnterprise ? s.participantTile : undefined}><strong>{[p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || "Participant"}</strong>{p.email && isEnterprise ? <small style={s.small}>{p.email}</small> : null}</div>)}</div> : <p style={s.muted}>Aucun participant rattaché pour le moment.</p>}
      </section> : null}

      <section style={{ ...s.card, ...(polished ? s.polishedCard : {}), ...s.fullWidth }}>
        <div>{polished ? <span style={s.sectionKicker}>{isEnterprise ? "Dossier partagé" : "Ressources"}</span> : null}<h2 style={s.h2}>Mes documents</h2>{polished ? <p style={s.muted}>{isEnterprise ? "Retrouvez les documents autorisés pour votre organisation et cette session, sans mélange avec les dossiers des autres parties prenantes." : "Les documents applicables à votre inscription restent regroupés ici."}</p> : null}</div>
        {publicProgramPdfUrl ? <a style={s.documentLink} href={publicProgramPdfUrl} target="_blank" rel="noreferrer">Télécharger le programme complet</a> : null}
        {resources.length ? <div style={s.documents}>{resources.map((doc: Json) => <div key={doc.id}><a style={{ ...s.documentLink, ...(polished ? s.polishedDocumentLink : {}) }} href={`/api/daily-portal/${token}/document?id=${doc.id}`} target="_blank" rel="noreferrer"><strong>{docLabel(doc)}</strong><span>{doc.version ? `Version ${doc.version}` : "Ouvrir le document"}</span></a><DailyTrainerResourceDetails document={doc}/></div>)}</div> : !publicProgramPdfUrl && !resourcesError ? <p style={s.muted}>Aucun document n’est disponible pour le moment.</p> : null}
      </section>

      {normalizedRole === "trainer" ? <section style={{ ...s.card, ...s.fullWidth }}><h2 style={s.h2}>Fiche de suivi de session</h2><form onSubmit={addFollowup} style={s.form}><select name="entry_type" defaultValue="incident"><option value="incident">Incident / difficulté</option><option value="adaptation">Adaptation</option></select><select name="level" defaultValue="info"><option value="info">Information</option><option value="attention">À suivre</option><option value="critical">Critique</option></select><input name="summary" required placeholder="Constat" /><textarea name="description" placeholder="Détails utiles" /><textarea name="action_taken" placeholder="Action engagée" /><button type="submit">Ajouter au suivi</button></form><div style={s.stack}>{followup.map((entry) => <article key={entry.id} style={s.followup}><strong>{entry.summary}</strong><span>{entry.entry_type} · {entry.level} · {entry.status === "resolved" ? "traité" : "ouvert"}</span>{entry.description ? <p>{entry.description}</p> : null}{entry.action_taken ? <p>Suite : {entry.action_taken}</p> : null}</article>)}</div></section> : null}

      {normalizedRole !== "learner" ? <section style={{ ...s.card, ...(isEnterprise ? s.polishedCard : {}), ...(isEnterprise ? s.fullWidth : {}) }}>
        <div>{isEnterprise ? <span style={s.sectionKicker}>Vos prochaines étapes</span> : null}<h2 style={s.h2}>Mes actions</h2>{isEnterprise ? <p style={s.muted}>Les actions disponibles ici concernent uniquement votre rôle de commanditaire.</p> : null}</div>
        <div style={isEnterprise ? s.actionGrid : s.linkStack}>{genericActions.map((action) => isEnterprise ? <article key={action.href} style={{ ...s.actionCard, ...s.actionInfo }}><div><strong>{action.label}</strong><p style={s.muted}>{action.detail}</p></div><a style={s.buttonLink} href={action.href}>Ouvrir</a></article> : <a key={action.href} href={action.href}>{action.label}</a>)}</div>
      </section> : null}
    </div> : null}
  </main>;
}

const s: Record<string, React.CSSProperties> = {
  page: { maxWidth: 1100, margin: "0 auto", padding: "2rem 1rem 5rem", color: "var(--ink)" },
  hero: { display: "grid", gap: 8, marginBottom: 18, padding: "1.2rem", border: "1px solid var(--sepia-mid)", background: "var(--paper)" },
  polishedHero: { padding: "clamp(1.35rem,4vw,2.2rem)", borderRadius: 22, boxShadow: "0 16px 38px rgba(88,57,31,.08)", background: "linear-gradient(145deg,var(--paper),#fff7e8)" },
  enterpriseHero: { background: "linear-gradient(145deg,var(--paper),#fff5df)" },
  kicker: { fontWeight: 800, color: "var(--rust)", fontSize: 12, textTransform: "uppercase", letterSpacing: ".08em" },
  title: { margin: 0, fontSize: "clamp(1.8rem,4vw,2.6rem)" },
  lead: { margin: 0, lineHeight: 1.6, color: "var(--ink-soft)", maxWidth: 820 },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(280px,100%),1fr))", gap: 14 },
  card: { display: "grid", gap: 10, padding: 18, border: "1px solid var(--sepia-mid)", background: "var(--paper)" },
  polishedCard: { padding: "clamp(1rem,3vw,1.4rem)", borderRadius: 18, boxShadow: "0 10px 26px rgba(88,57,31,.055)" },
  fullWidth: { gridColumn: "1 / -1" },
  cardHead: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" },
  sectionKicker: { display: "block", marginBottom: 4, fontWeight: 800, color: "var(--rust)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".09em" },
  h2: { margin: 0, fontSize: 20 },
  badge: { padding: ".34rem .65rem", border: "1px solid var(--sepia-mid)", borderRadius: 999, fontSize: 12, fontWeight: 800, background: "#fff8ec" },
  phaseCard: { gridColumn: "1 / -1", padding: ".9rem 1rem", border: "1px solid var(--sepia-mid)", borderRadius: 18, background: "var(--paper)", overflow: "hidden" },
  phaseLine: { display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 },
  phaseStep: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: ".65rem .7rem", borderRadius: 12, color: "var(--ink-soft)", fontSize: 12, fontWeight: 800 },
  phaseStepActive: { background: "#f1dfbe", color: "var(--rust)" },
  sessionFacts: { display: "grid", gap: 4, padding: ".8rem 1rem", borderRadius: 12, background: "#fffaf1" },
  actionGrid: { display: "grid", gap: 10 },
  actionCard: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "clamp(.85rem,2vw,1rem)", border: "1px solid var(--sepia-mid)", borderRadius: 14, flexWrap: "wrap", background: "#fffdf8" },
  actionTodo: { borderColor: "#c99b68", background: "#fff8ed" },
  actionDone: { borderColor: "#94aa7b", background: "#f8fff3" },
  actionInfo: { background: "#fbf7ef" },
  muted: { margin: ".25rem 0 0", color: "var(--ink-soft)", lineHeight: 1.5 },
  buttonLink: { display: "inline-block", padding: ".5rem .72rem", background: "var(--rust)", color: "#fff", textDecoration: "none", fontWeight: 800, borderRadius: 8 },
  done: { fontSize: 12, fontWeight: 800, color: "#45663f" },
  todo: { fontSize: 12, fontWeight: 800, color: "var(--rust)" },
  info: { fontSize: 12, fontWeight: 800, color: "var(--rust)" },
  participantRow: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: 10, border: "1px solid var(--sepia-mid)", flexWrap: "wrap" },
  participantList: { display: "grid", gap: 8 },
  participantTile: { display: "grid", gap: 3, padding: ".75rem .85rem", border: "1px solid var(--sepia-mid)", borderRadius: 12, background: "#fffdf8" },
  small: { color: "var(--ink-soft)", overflowWrap: "anywhere" },
  documents: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(220px,100%),1fr))", gap: 10 },
  documentLink: { display: "grid", gap: 4, padding: 12, border: "1px solid var(--sepia-mid)", color: "var(--ink)", textDecoration: "none" },
  polishedDocumentLink: { borderRadius: 12, background: "#fffdf8", padding: 14 },
  form: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 },
  stack: { display: "grid", gap: 8 },
  linkStack: { display: "grid", gap: 6 },
  followup: { display: "grid", gap: 4, padding: 10, border: "1px solid var(--sepia-mid)" },
  error: { padding: 12, border: "1px solid #a64", background: "#fff4ef" },
  success: { padding: 12, border: "1px solid #7a8", background: "#f4fff5" },
};
