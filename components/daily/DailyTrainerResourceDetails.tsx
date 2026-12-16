import { dailyPedagogicalLink } from "@/lib/dailyPedagogicalResource";

export default function DailyTrainerResourceDetails({ document }: { document: Record<string, unknown> }) {
  if (document.document_type !== "trainer_resource" || document.status !== "published" ||
    !document.metadata || typeof document.metadata !== "object") return null;
  const metadata = document.metadata as Record<string, unknown>;
  if (metadata.resource_format === "link") {
    const href = dailyPedagogicalLink(metadata.resource_url);
    return href ? <a href={href} target="_blank" rel="noopener noreferrer">Ouvrir le lien de la ressource</a> : null;
  }
  return metadata.resource_format === "text" && typeof metadata.resource_text === "string" && metadata.resource_text.length <= 8000
    ? <details><summary>Lire le texte</summary><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{metadata.resource_text}</p></details>
    : null;
}
