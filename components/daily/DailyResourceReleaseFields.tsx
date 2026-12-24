"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

export default function DailyResourceReleaseFields({ sessionOptions, field, input, hint }: {
  sessionOptions: boolean; field: CSSProperties; input: CSSProperties; hint: CSSProperties;
}) {
  const [mode, setMode] = useState("immediate");
  const select = useRef<HTMLSelectElement>(null);
  const effectiveMode = !sessionOptions && ["before", "first_day", "last_day"].includes(mode) ? "immediate" : mode;
  useEffect(() => {
    const form = select.current?.form;
    const reset = () => setMode("immediate");
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, []);
  return <>
    <label style={field}>Disponible à partir de
      <select style={input} ref={select} name="release_mode" value={effectiveMode} onChange={event => setMode(event.target.value)}>
        <option value="immediate">Dès maintenant</option>
        {sessionOptions && <>
          <option value="before">Avant la formation (dès l’enregistrement)</option>
          <option value="first_day">Dès le premier jour</option>
          <option value="last_day">Dès le dernier jour</option>
        </>}
        <option value="custom">À une date précise</option>
      </select>
      {(effectiveMode === "first_day" || effectiveMode === "last_day") &&
        <small style={hint}>À partir de minuit, heure de Paris, selon les dates actuelles de la session.</small>}
    </label>
    {effectiveMode === "custom" && <label style={field}>
      Date et heure (Paris)
      <input type="datetime-local" name="available_from" required style={input} />
    </label>}
  </>;
}
