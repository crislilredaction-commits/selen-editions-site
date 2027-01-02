"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import DailyResourceReleaseFields from "@/components/daily/DailyResourceReleaseFields";

const field = { display: "grid", gap: 6 };
const input = { border: "1px solid #d8b989", padding: 8, background: "white" };
const hint = { color: "#685444" };

export default function DailyFirstSessionResources({ sessionId, sessionsHref, validationWarning }: {
  sessionId: string; sessionsHref: string; validationWarning?: string;
}) {
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [recorded, setRecorded] = useState<{ name: string; availableFrom: string }[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const form = event.currentTarget;
    const body = new FormData(form);
    const name = String(body.get("title") ?? "").trim();
    if (!name) return setError("Indiquez un titre pour la ressource.");
    body.set("scope", "session");
    body.set("audience", "learner");
    body.set("session_id", sessionId);
    body.set("resource_kind", "file");
    running.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/client/daily/learner-shared-documents", { method: "POST", body });
      const result = await response.json().catch(() => null);
      if (!response.ok) return setError(result?.error ?? "La ressource n’a pas pu être enregistrée.");
      const availableFrom = result?.document?.metadata?.available_from;
      if (typeof availableFrom !== "string" || !Number.isFinite(Date.parse(availableFrom))) throw Error("Confirmation non vérifiable");
      setRecorded(items => [...items, { name, availableFrom }]);
      form.reset();
    } catch {
      setError("Enregistrement non vérifié. Consultez la bibliothèque des ressources avant de renvoyer le fichier.");
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return <section className="gazette-card grid gap-4 p-4 md:p-6" aria-labelledby="first-session-resources-title">
    <p role="status">La session est enregistrée.</p>
    {validationWarning && <p>{validationWarning}</p>}
    <h1 id="first-session-resources-title" className="text-2xl font-bold">Déposez les ressources de cette session</h1>
    <p>Cette étape est facultative. Chaque fichier ci-dessous sera partagé uniquement avec les stagiaires de la session que vous venez de créer. Ne déposez pas vos corrigés ici.</p>
    <form onSubmit={submit} className="grid gap-3">
      <label style={field}>Titre du fichier<input name="title" required maxLength={150} style={input} /></label>
      <label style={field}>Fichier à partager<input name="file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp" required />
        <small style={hint}>PDF, Word, Excel/CSV ou image, 10 Mo maximum.</small>
      </label>
      <DailyResourceReleaseFields sessionOptions field={field} input={input} hint={hint} />
      <button type="submit" className="w-fit rounded border px-3 py-2" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer cette ressource"}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    <ul className="grid gap-1" aria-live="polite">
      {recorded.map(({ name, availableFrom }, index) => <li key={index}>{name} · disponible le {new Date(availableFrom).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })}</li>)}
    </ul>
    <Link href={sessionsHref} className="w-fit underline">Terminer et voir mes sessions</Link>
  </section>;
}
