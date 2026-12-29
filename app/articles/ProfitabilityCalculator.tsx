"use client";

import { useState } from "react";

const money = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

const initial = { price: "600", hours: "15", costs: "40", target: "50" };

const fields = [
  { key: "price", label: "Prix facturé (€)", step: "0.01", min: "0" },
  { key: "hours", label: "Temps total (heures)", step: "0.25", min: "0.01" },
  { key: "costs", label: "Frais directs (€)", step: "0.01", min: "0" },
  { key: "target", label: "Objectif horaire (€)", step: "0.01", min: "0" },
] as const;

export default function ProfitabilityCalculator() {
  const [values, setValues] = useState(initial);
  const read = (value: string) => value.trim() === "" ? NaN : Number(value);
  const price = read(values.price);
  const hours = read(values.hours);
  const costs = read(values.costs);
  const target = read(values.target);
  const valid = [price, hours, costs, target].every(Number.isFinite)
    && price >= 0 && hours > 0 && costs >= 0 && target >= 0;
  const hourly = valid ? (price - costs) / hours : NaN;
  const minimum = valid ? hours * target + costs : NaN;
  const display = valid && Number.isFinite(hourly) && Number.isFinite(minimum);

  return (
    <aside aria-labelledby="profitability-title" className="mt-6 rounded-xl border border-[#b28a62]/50 bg-[#fbf2e3] p-4 shadow-sm sm:p-6">
      <h3 id="profitability-title" className="font-['Playfair_Display'] text-xl font-bold text-[#3e2a1f] sm:text-2xl">
        Combien vous rapporte réellement votre formation ?
      </h3>
      <p className="mt-2 text-sm leading-6 text-[#6b513d]">
        Modifiez les quatre valeurs : les résultats se recalculent immédiatement.
      </p>
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map(({ key, label, step, min }) => (
          <label key={key} className="flex flex-col gap-1.5 text-sm font-medium text-[#3e2a1f]">
            {label}
            <input
              type="number"
              inputMode="decimal"
              min={min}
              step={step}
              value={values[key]}
              onChange={(event) => setValues((prev) => ({ ...prev, [key]: event.target.value }))}
              className="min-w-0 w-full rounded-md border border-[#b28a62]/70 bg-white/80 px-3 py-2.5 text-base text-[#3e2a1f] focus:outline-none focus:ring-2 focus:ring-[#8a6243]"
            />
          </label>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true" className="mt-5 grid grid-cols-1 gap-3 border-t border-[#b28a62]/30 pt-5 sm:grid-cols-2">
        <div className="rounded-lg bg-white/65 p-4">
          <p className="text-sm leading-5 text-[#6b513d]">Montant horaire après frais directs, avant cotisations et autres charges</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#3e2a1f]">{display ? money.format(hourly) + "/h" : "—"}</p>
        </div>
        <div className="rounded-lg bg-white/65 p-4">
          <p className="text-sm leading-5 text-[#6b513d]">Tarif minimal correspondant à votre objectif</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[#3e2a1f]">{display ? money.format(minimum) : "—"}</p>
        </div>
      </div>
      {!display && <p role="status" className="mt-3 text-sm text-[#8b3c23]">Renseignez des montants positifs ou nuls et un temps de travail strictement supérieur à zéro.</p>}
      <p className="mt-4 text-xs leading-5 text-[#6b513d]">
        Simulation indicative, hors cotisations, fiscalité et autres charges non renseignées. Utilisez des montants sur une base fiscale cohérente (par exemple hors TVA). Ne comptez pas deux fois les mêmes frais directs. Aucune valeur saisie n’est transmise ni enregistrée par cet outil.
      </p>
      <button type="button" onClick={() => setValues(initial)} className="mt-4 rounded-md border border-[#8a6243] px-3 py-2 text-sm font-medium text-[#6b513d] hover:bg-[#efe3cf] focus:outline-none focus:ring-2 focus:ring-[#8a6243]">
        Réinitialiser l’exemple
      </button>
    </aside>
  );
}
