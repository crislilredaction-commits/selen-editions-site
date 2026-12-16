"use client";

import { FormEvent, useEffect, useState } from "react";
import { assistanceFetch } from "@/components/AgentAssistanceBanner";
import LoadingMascot from "@/components/ui/LoadingMascot";

type Profile = {
  id: string;
  display_name?: string | null;
  professional_email?: string | null;
  phone?: string | null;
  biography?: string | null;
  specialties?: string[] | null;
};

const inputClass = "w-full border border-[#b28a62]/45 bg-[#fffdf8] px-3 py-2.5 text-[#3e2a1f] outline-none transition focus:border-[#8a4b24] focus:ring-2 focus:ring-[#8a4b24]/10";

export default function TrainerProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await assistanceFetch("/api/client/daily/trainer-profile", { cache: "no-store", signal: controller.signal });
        const body = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(body.error ?? "Profil formateur indisponible.");
        if (body.assistance) throw new Error("Le profil personnel n’est pas modifiable en mode assistance.");
        if (!body.profile) throw new Error("Aucun profil formateur personnel n’est rattaché à ce compte.");
        setProfile(body.profile);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Profil formateur indisponible.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/client/daily/trainer-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          professional_email: form.get("professional_email"),
          phone: form.get("phone"),
          biography: form.get("biography"),
          specialties: String(form.get("specialties") || "").split(/[,;\n]/).map((item) => item.trim()).filter(Boolean),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Enregistrement impossible.");
      setProfile(body.profile);
      setMessage("Votre profil formateur est enregistré.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingMascot message="Selen charge votre profil formateur…" />;
  return (
    <main className="mx-auto max-w-4xl px-4 pb-12 pt-6 md:px-6">
      <h1 className="mb-5 text-3xl font-bold md:text-4xl">Mon profil formateur</h1>
      {error ? <p role="alert" className="mb-4 border border-[#8a4b24] bg-[#f8efdf] p-4 text-[#8a4b24]">{error}</p> : null}
      {message ? <p role="status" className="mb-4 border border-[#78915f] bg-[#f4faed] p-4 text-[#49643e]">{message}</p> : null}
      {profile ? (
        <form onSubmit={save} className="gazette-card p-5 md:p-7">
              <div className="gazette-band" />
              <div className="pt-2">
                <span className="gazette-label">Profil professionnel</span>
                <h2 className="mt-4 text-3xl font-bold text-[#3e2a1f]">Vos informations formateur</h2>
                <p className="mt-2 max-w-2xl leading-6 text-[#5a4031]">Ces informations peuvent évoluer à tout moment. Elles servent à garder votre profil professionnel à jour sans imposer de liste de compétences artificielle.</p>
              </div>

              <div className="mt-6 grid gap-5">
                <label className="grid gap-2">
                  <span className="font-bold text-[#3e2a1f]">Compétences / spécialités</span>
                  <textarea name="specialties" rows={7} defaultValue={(profile.specialties ?? []).join("\n")} placeholder="Décrivez librement vos compétences, une par ligne si vous le souhaitez…" className={inputClass} />
                  <small className="text-[#6e4a32]">Expression libre : aucune liste imposée.</small>
                </label>

                <label className="grid gap-2">
                  <span className="font-bold text-[#3e2a1f]">Présentation / expérience</span>
                  <textarea name="biography" rows={8} defaultValue={profile.biography ?? ""} placeholder="Parcours, expériences, domaines d’intervention, méthodes…" className={inputClass} />
                </label>

                <div className="grid gap-4 md:grid-cols-2">
                  <label className="grid gap-2">
                    <span className="font-bold text-[#3e2a1f]">Email professionnel</span>
                    <input name="professional_email" type="email" defaultValue={profile.professional_email ?? ""} className={inputClass} />
                  </label>
                  <label className="grid gap-2">
                    <span className="font-bold text-[#3e2a1f]">Téléphone</span>
                    <input name="phone" defaultValue={profile.phone ?? ""} className={inputClass} />
                  </label>
                </div>
              </div>

              <div className="mt-6 border-t border-[#b28a62]/30 pt-5">
                <button disabled={saving} className="border border-[#8a4b24] bg-[#8a4b24] px-4 py-2.5 font-['Cinzel'] text-[0.66rem] font-bold uppercase tracking-[0.1em] text-white transition hover:bg-[#713c1d] disabled:opacity-60">
                  {saving ? "Enregistrement…" : "Enregistrer mon profil"}
                </button>
              </div>
            </form>
      ) : null}
    </main>
  );
}
