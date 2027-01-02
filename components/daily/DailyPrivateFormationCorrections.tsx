"use client";

import { useEffect, useRef, useState } from "react";
import { assistanceFetch } from "@/components/AgentAssistanceBanner";
import {
  formationCorrectionKinds, formationCorrectionMaxBytes, type FormationCorrectionKind,
} from "@/lib/dailyFormationCorrections";

type Correction = { kind: FormationCorrectionKind; updated_at: string };

export default function DailyPrivateFormationCorrections({ formationId }: { formationId: string }) {
  const section = useRef<HTMLElement>(null);
  const [corrections, setCorrections] = useState<Correction[] | null>(null);
  const [error, setError] = useState("");
  const endpoint = `/api/client/daily/formations/corriges?formation=${encodeURIComponent(formationId)}`;

  useEffect(() => {
    const controller = new AbortController();
    if (window.location.hash === "#corriges-prives") section.current?.scrollIntoView();
    async function load() {
      try {
        const response = await assistanceFetch(endpoint, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) setCorrections(data.corrections ?? []);
      } catch {
        if (!controller.signal.aborted) setError("Impossible d’afficher les corrigés privés. Vérifiez votre accès de gestion ou réessayez.");
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint]);

  return (
    <section ref={section} id="corriges-prives" aria-labelledby="corriges-prives-title" className="mt-5 grid gap-3 border border-[#d8b989] bg-[#fffaf0] p-5">
      <h2 id="corriges-prives-title" className="text-xl font-bold">Corrigés privés de cette version</h2>
      <p>Déposez le corrigé ou la grille de positionnement et le corrigé ou barème de l’évaluation finale. Ces PDF ne sont transmis ni aux candidats, ni aux apprenants, ni aux employeurs.</p>
      <p className="text-sm">PDF de 2 Mo maximum par fichier. Si vous modifiez l’évaluation, enregistrez-la avant de déposer les corrigés de la nouvelle version.</p>
      {error ? <p role="alert">{error}</p> : corrections === null ? <p role="status">Recherche des corrigés…</p> :
        formationCorrectionKinds.map(({ id, label }) => (
          <CorrectionField key={id} id={id} label={label} url={`${endpoint}&kind=${id}`}
            deposited={corrections.some(({ kind }) => kind === id)}
            onSaved={(saved) => setCorrections((old) => [...(old ?? []).filter(({ kind }) => kind !== saved.kind), saved])} />
        ))}
    </section>
  );
}

function CorrectionField({ id, label, url, deposited, onSaved }: {
  id: FormationCorrectionKind; label: string; url: string; deposited: boolean;
  onSaved: (saved: Correction) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<{ busy?: boolean; error?: string; notice?: string }>({});
  const [inputKey, setInputKey] = useState(0);

  async function upload() {
    if (!file || state.busy) return;
    if (file.size < 8 || file.size > formationCorrectionMaxBytes) {
      setState({ error: "Choisissez un PDF de 2 Mo maximum." });
      return;
    }
    if (deposited && !window.confirm("Remplacer le corrigé déjà déposé pour cette version ?")) return;
    setState({ busy: true });
    try {
      const response = await assistanceFetch(url, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: file });
      const data = await response.json();
      if (!response.ok || data.kind !== id) throw new Error(data.error ?? "Le dépôt n’a pas pu être confirmé.");
      onSaved(data);
      setFile(null);
      setInputKey((key) => key + 1);
      setState({ notice: "Corrigé enregistré." });
    } catch (cause) {
      setState({ error: cause instanceof Error ? cause.message : "Le dépôt a échoué." });
    }
  }

  return (
    <div className="grid gap-2 border border-[#d8b989] bg-white p-3">
      <label className="grid gap-1 font-semibold">
        {label}
        <input key={inputKey} type="file" accept=".pdf,application/pdf" disabled={state.busy}
          onChange={(event) => { setFile(event.target.files?.[0] ?? null); setState({}); }} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="border border-[#8a4b24] px-3 py-2 disabled:opacity-50" onClick={() => void upload()} disabled={!file || state.busy}>
          {state.busy ? "Dépôt…" : deposited ? "Remplacer le PDF" : "Déposer le PDF"}
        </button>
        {deposited ? <a href={url} className="underline" aria-label={`Télécharger : ${label}`}>Télécharger le PDF privé</a> : <span>Aucun PDF déposé.</span>}
      </div>
      {state.error ? <p role="alert">{state.error}</p> : state.notice ? <p role="status">{state.notice}</p> : null}
    </div>
  );
}
