"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/app/lib/supabase/client";
import { assistanceFetch, getStoredAssistanceToken, withAssistanceToken } from "@/components/AgentAssistanceBanner";
import DailyDashboardOverviewV2 from "@/components/daily/DailyDashboardOverviewV2";
import RecentPublishedDocumentsCard from "@/components/daily/RecentPublishedDocumentsCard";
import DailyIntentLinks from "@/components/daily/DailyIntentLinks";
import { dailyChoicePath, dailyMainActions } from "@/lib/dailyClientNavigation";
import LoadingMascot from "@/components/ui/LoadingMascot";

export default function ClientDailyPage() {
  const router = useRouter();
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const assistanceToken = getStoredAssistanceToken();
        if (!assistanceToken) {
          const { data, error: authError } = await supabase.auth.getUser();
          if (authError || !data.user) {
            router.replace("/client/login");
            return;
          }
        }

        const onboardingRes = await assistanceFetch("/api/client/daily/onboarding", { cache: "no-store" });
        const onboardingData = await onboardingRes.json().catch(() => null);

        if (!onboardingRes.ok) {
          if (!cancelled) {
            setError(onboardingData?.error ?? "Impossible d'ouvrir Selen Daily pour le moment.");
            setLoading(false);
          }
          return;
        }

        if (onboardingData?.onboarding?.status !== "completed") {
          router.replace(withAssistanceToken("/client/daily/onboarding"));
          return;
        }

        if (!cancelled) setLoading(false);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Impossible d'ouvrir Selen Daily pour le moment.");
          setLoading(false);
        }
      }
    }

    void boot();
    return () => { cancelled = true; };
  }, [router, supabase]);

  if (loading) {
    return <LoadingMascot message="Sélion ouvre votre tableau de bord Daily…" />;
  }

  if (error) {
    return (
      <main style={{ maxWidth: 760, margin: "0 auto", padding: "3rem 1.25rem" }}>
        <div style={{ border: "1px solid var(--rust)", background: "rgba(138,75,36,.06)", padding: "1rem", color: "var(--rust)" }}>{error}</div>
      </main>
    );
  }

  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pt-5 md:px-6" aria-labelledby="daily-intents-title">
        <div className="gazette-card p-5 md:p-7">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="daily-intents-title" className="text-3xl font-bold">Je veux…</h2>
            <Link href={withAssistanceToken(dailyChoicePath)} className="text-[#8a4b24] underline">Changer d’espace</Link>
          </div>
          <DailyIntentLinks actions={dailyMainActions} />
          {getStoredAssistanceToken() ? null : <Link href="/client/daily/suivi#signalements-session" className="mt-4 inline-flex min-h-11 items-center border border-[#8a4b24] bg-[#f7ebdc] px-4 py-2 font-semibold text-[#633615]">
            Signaler un incident, une difficulté ou une remarque
          </Link>}

          <div className="mt-4">
            <Link href={withAssistanceToken("/client/daily/formateur")} className="inline-flex min-h-11 items-center gap-2 text-[#8a4b24] underline">
              {getStoredAssistanceToken() ? "Consulter les sessions des formateurs" : "J’anime une formation"}
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>
      <RecentPublishedDocumentsCard />
      <DailyDashboardOverviewV2 />
    </>
  );
}
