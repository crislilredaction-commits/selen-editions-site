"use client";
import { useState, type FormEvent } from "react";

export function DailySessionQualityReport({ sessionId, endpoint = "/api/client/daily/quality-reports", onSaved, sessionOptions, onSelectSession, initiallyOpen = false }: { sessionId?: string; endpoint?: string; onSaved?: () => void; sessionOptions?: { id: string; label: string }[]; onSelectSession?: (id: string) => void; initiallyOpen?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (sessionOptions && !sessionId)) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, kind: fields.get("kind"), title: fields.get("title"), message: fields.get("message") }) });
      const result = await response.json();
      if (!response.ok || !result.id) {
        setFailed(true);
        setNotice(result.error || "Le signalement n’a pas pu être enregistré.");
        return;
      }
      form.reset();
      setFailed(false);
      setNotice("Votre signalement a bien été enregistré.");
      onSaved?.();
    } catch {
      setFailed(true);
      setNotice("Enregistrement non confirmé. Vérifie avant de réessayer.");
    } finally { setBusy(false); }
  }
  return <details open={initiallyOpen || undefined}>
    <summary className="min-h-11 cursor-pointer border border-[#8a4b24] bg-[#f7ebdc] px-4 py-3 font-semibold text-[#633615]">Signaler un incident, une difficulté ou une remarque</summary>
    <form onSubmit={submit}>
      {sessionOptions ? <label className="mt-3 block">Session concernée
        <select required value={sessionId ?? ""} onChange={(event) => onSelectSession?.(event.target.value)}>
          <option value="">Choisir une session</option>
          {sessionOptions.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label> : null}
      {sessionOptions?.length === 0 ? <p>Aucune session affectée pour le moment.</p> : null}
      <fieldset disabled={busy || Boolean(sessionOptions && !sessionId)} className="mt-3 grid gap-3">
        <label>Type de signalement <select name="kind" required><option value="">Choisir</option><option value="incident">Incident</option><option value="difficulty">Difficulté</option><option value="remark">Remarque</option></select></label>
        <label>Titre <input name="title" required maxLength={120} /></label>
        <label>Description <textarea name="message" required maxLength={4000} /></label>
        <button type="submit">{busy ? "Enregistrement…" : "Enregistrer le signalement"}</button>
      </fieldset>
    </form>
    {notice && <p role={failed ? "alert" : "status"}>{notice}</p>}
  </details>;
}
