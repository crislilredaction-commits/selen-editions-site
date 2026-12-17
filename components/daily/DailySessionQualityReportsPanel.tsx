"use client";
import { useEffect, useState } from "react";
import { DailySessionQualityReport } from "@/components/daily/DailySessionQualityReport";

type Report = { id: string; category: string; title: string; observation: string | null; event_date: string | null; event_source: string | null; status: string };
const labels: Record<string, string> = { incident: "Incident", difficulty: "Difficulté", improvement: "Remarque" };

export function DailySessionQualityReportsPanel({ sessionId }: { sessionId: string }) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(`/api/client/daily/quality-reports?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !Array.isArray(data.reports)) {
          setReports(null);
          setError(data.error || "Chargement des signalements impossible.");
          return;
        }
        setReports(data.reports);
        setError("");
      } catch {
        if (!controller.signal.aborted) {
          setReports(null);
          setError("Chargement des signalements impossible.");
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [sessionId, revision]);

  return <section className="my-4 grid gap-3 rounded-lg border p-4">
    <h2 className="text-xl font-semibold">Signalements de la session</h2>
    {error ? <p role="alert">{error}</p> : reports === null ? <p role="status">Chargement…</p> : <>
      <DailySessionQualityReport initiallyOpen sessionId={sessionId} onSaved={() => setRevision((value) => value + 1)} />
      {reports.length === 0 ? <p>Aucun signalement enregistré.</p> : <ul className="grid gap-3">{reports.map((report) =>
        <li key={report.id} className="rounded border p-3">
          <strong>{labels[report.category] ?? "Signalement"} : {report.title}</strong>
          <p>{[report.event_date, report.event_source].filter(Boolean).join(" · ")}</p>
          {report.observation ? <p className="whitespace-pre-wrap">{report.observation}</p> : null}
        </li>)}</ul>}
    </>}
  </section>;
}
