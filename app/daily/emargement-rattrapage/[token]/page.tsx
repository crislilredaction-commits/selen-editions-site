import type { Metadata } from "next";
import LateAttendanceForm from "@/components/daily/LateAttendanceForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Régulariser mon émargement", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function FirstLateAttendancePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <LateAttendanceForm role="learner" token={token} slotId="" scoped />;
}
