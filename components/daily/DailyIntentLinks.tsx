"use client";

import Link from "next/link";
import { withAssistanceToken } from "@/components/AgentAssistanceBanner";

export type DailyIntentAction = { title: string; detail: string; href: string };

export default function DailyIntentLinks({ actions, primary = false }: { actions: readonly DailyIntentAction[]; primary?: boolean }) {
  return (
    <ul className={`grid gap-3 sm:grid-cols-2 ${primary ? "" : "lg:grid-cols-3"}`}>
      {actions.map(({ title, detail, href }) => (
        <li key={href}>
          <Link
            href={withAssistanceToken(href)}
            className="flex h-full min-h-16 items-center justify-between gap-3 border border-[#b28a62]/50 bg-[#fffaf0]/75 px-4 py-3 text-[#3e2a1f] no-underline hover:bg-[#efe3cf] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a4b24]"
          >
            <span>
              <strong className="block text-lg leading-tight">{title}</strong>
              <span className="mt-1 block text-sm leading-snug text-[#5a4031]">{detail}</span>
            </span>
            <span aria-hidden="true" className="text-xl text-[#8a4b24]">→</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
