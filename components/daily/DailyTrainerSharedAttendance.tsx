"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ApplicationSignature from "@/components/daily/ApplicationSignature";
import { getStoredAssistanceToken } from "@/components/AgentAssistanceBanner";

type Slot = { id: string; slot_date: string; starts_at: string; ends_at: string; label?: string };
type Person = { id: string; name: string; eligible: boolean; signed: boolean };
const hours = (slot: Slot) => `${slot.starts_at.slice(0, 5)}–${slot.ends_at.slice(0, 5)}`;
const panel = { padding: 16, border: "1px solid currentColor", borderRadius: 12, marginBlock: 12 };
const button = { minHeight: 44, padding: "8px 14px", margin: "4px 4px 4px 0", cursor: "pointer" };

export default function DailyTrainerSharedAttendance({
  sessionId, onSaved,
}: { sessionId: string; onSaved: () => void }) {
  const url = `/api/client/daily/trainer-shared-attendance?session_id=${encodeURIComponent(sessionId)}`;
  const [available, setAvailable] = useState(false);
  const [opened, setOpened] = useState(false);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState("");
  const [roster, setRoster] = useState<{ slotId: string; people: Person[]; consentText: string } | null>(null);
  const [chosen, setChosen] = useState<Person | null>(null);
  const [signature, setSignature] = useState("");
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const getSlots = useCallback(async (signal?: AbortSignal) => {
    if (getStoredAssistanceToken()) return;
    try {
      const r = await fetch(url, { cache: "no-store", signal });
      if (signal?.aborted) return;
      if (r.status === 404 || r.status === 403) { setAvailable(false); return; }
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (signal?.aborted) return;
      const next = Array.isArray(data.slots) ? data.slots as Slot[] : [];
      setAvailable(true); setSlots(next);
      setSlotId(previous => next.some(s => s.id === previous) ? previous : next.length === 1 ? next[0].id : "");
    } catch { if (!signal?.aborted) setError("Impossible de vérifier les créneaux. Réessaie."); }
  }, [url]);

  useEffect(() => {
    const controller = new AbortController();
    void getSlots(controller.signal);
    return () => controller.abort();
  }, [getSlots]);

  useEffect(() => {
    if (!opened || !slotId || getStoredAssistanceToken()) return;
    const controller = new AbortController();
    fetch(url + "&slot_id=" + encodeURIComponent(slotId), { signal: controller.signal, cache: "no-store" })
      .then(async r => {
        const d = await r.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!r.ok) { setError(d.error || "La liste est indisponible."); return; }
        setRoster({ slotId, people: Array.isArray(d.participants) ? d.participants : [], consentText: String(d.consentText ?? "") });
      }).catch(() => { if (!controller.signal.aborted) setError("La liste est indisponible."); });
    return () => controller.abort();
  }, [url, slotId, opened, loadVersion]);

  useEffect(() => {
    const el = dialog.current;
    if (chosen && el && !el.open) el.showModal();
  }, [chosen]);

  function reset() {
    dialog.current?.close(); setChosen(null); setSignature(""); setConsent(false);
  }

  function handBack() {
    reset(); setError(""); setMessage("Rendez l’appareil au formateur.");
  }

  async function save() {
    if (!chosen || !signature || !consent || !slotId || sending.current || getStoredAssistanceToken()) return;
    sending.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const r = await fetch(url, { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotId, enrolmentId: chosen.id, trainerConfirmed: true, consent: true, signature }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) {
        if (r.status === 409) { reset(); setLoadVersion(v => v + 1); }
        setError(d.error || "La signature n’a pas pu être confirmée.");
        return;
      }
      setRoster(prev => prev?.slotId === slotId ? { ...prev,
        people: prev.people.map(p => p.id === chosen.id ? { ...p, eligible: false, signed: true } : p),
      } : prev);
      reset(); setMessage("Signature enregistrée. Rendez l’appareil au formateur."); onSaved();
    } catch { setError("La signature n’a pas pu être confirmée. Réessaie ou actualise la feuille."); }
    finally { sending.current = false; setBusy(false); }
  }

  if (!available) return null;
  const slot = slots.find(s => s.id === slotId);
  const people = roster?.slotId === slotId ? roster.people : [];
  return <section style={panel} aria-labelledby="daily-shared-attendance-title">
    <h3 id="daily-shared-attendance-title">Faire signer les apprenants sur cet appareil</h3>
    <p>En présentiel, chacun peut signer ici sans se connecter, ou signer depuis son espace personnel.</p>
    {message && !chosen ? <div>
      <p role="status">{message}</p>
      <button style={button} type="button" onClick={() => { setMessage(""); setLoadVersion(v => v + 1); }}>Reprendre la feuille (formateur)</button>
    </div> : null}
    {!chosen && !message && (!opened ? <button style={button} type="button" onClick={() => { setOpened(true); void getSlots(); }}>Ouvrir la feuille partagée</button> : <>
      {!slots.length ? <p role="status">Aucun créneau présentiel ouvert pour le moment.</p> :
        <label>Créneau <select value={slotId} onChange={e => { setSlotId(e.target.value); setError(""); setMessage(""); }}>
          <option value="">Choisir un créneau</option>
          {slots.map(s => <option value={s.id} key={s.id}>{s.slot_date} · {hours(s)}{s.label ? " · " + s.label : ""}</option>)}
        </select></label>}
      <button style={button} type="button" onClick={() => { setError(""); void getSlots(); setLoadVersion(v => v + 1); }}>Actualiser</button>
      <button style={button} type="button" onClick={() => { reset(); setRoster(null); setOpened(false); setError(""); setMessage(""); }}>Fermer la feuille</button>
      {slot && <><p>Formateur : vérifiez l’identité de la personne, puis sélectionnez son nom avant de lui passer l’appareil.</p>
        {roster?.slotId === slotId && !people.length ? <p>Aucune inscription confirmée à afficher.</p> : null}
        <ul>{people.map(p => <li key={p.id}>{p.name} {p.signed ? "· Signé" : p.eligible ?
          <button type="button" style={button} onClick={() => { setMessage(""); setError(""); setChosen(p); }}
            aria-label={`Identité vérifiée : faire signer ${p.name}`}>Identité vérifiée, faire signer</button> : "· À vérifier par l’organisme"}</li>)}</ul>
      </>}
      {error && <p role="alert">{error}</p>}
    </>)}
    {chosen && slot && roster && <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!sending.current) handBack(); }}
      style={{ width: "min(90vw, 630px)", maxHeight: "90dvh", overflow: "auto", padding: 16 }}
      aria-labelledby="daily-shared-signature-title">
      <h3 id="daily-shared-signature-title">Votre signature · {chosen.name}</h3>
      <p>{slot.slot_date} · {hours(slot)}. Vérifiez qu’il s’agit bien de votre nom avant de signer.</p>
      <ApplicationSignature key={chosen.id + slotId} title="Signature de présence"
        ariaLabel="Tracer sa propre signature" consentText={roster.consentText} consent={consent}
        onConsentChange={setConsent} onSignatureChange={setSignature} />
      {error && <p role="alert">{error}</p>}
      <button type="button" style={button} disabled={busy || !signature || !consent || !roster.consentText}
        onClick={() => void save()}>{busy ? "Enregistrement…" : "Enregistrer ma signature"}</button>
      <button type="button" style={button} disabled={busy} onClick={handBack}>Annuler et rendre l’appareil</button>
    </dialog>}
  </section>;
}
