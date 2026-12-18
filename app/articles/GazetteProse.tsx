import type { ReactNode } from "react";

// Published Gazette copy uses simple Markdown; render as React nodes, never HTML.
function inline(text: string): ReactNode[] {
  const pattern = /(https?:\/\/[^\s<>"*]+|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/gu;
  return text.split(pattern).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
    const href = part.replace(/[.,;:!?]+$/u, "");
    return (
      <span key={i}>
        <a className="underline underline-offset-2 [overflow-wrap:anywhere]" href={href}>{href}</a>
        {part.slice(href.length)}
      </span>
    );
  });
}

function blockKind(line: string) {
  if (/^\d+[.)]\s+/u.test(line)) return "ol";
  if (/^(?:[-*•]\s+|☐\s*)/u.test(line)) return "ul";
  if (/^#{1,6}\s+/u.test(line)) return "heading";
  return "p";
}

export default function GazetteProse({ text, className }: { text: string; className?: string }) {
  const lines = text.split(/\r?\n/u).map((line) => line.trim());
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i]) { i++; continue; }
    const key = i;
    const kind = blockKind(lines[i]);
    if (kind === "heading") {
      blocks.push(<h3 key={key} className="text-lg font-semibold">{inline(lines[i++].replace(/^#+\s+/u, ""))}</h3>);
      continue;
    }
    const group: string[] = [];
    while (i < lines.length && lines[i] && blockKind(lines[i]) === kind) group.push(lines[i++]);
    if (kind === "ol" || kind === "ul") {
      const items = group.map((line, n) => (
        <li key={n}>{line.startsWith("☐") ? inline(line) : inline(line.replace(/^(?:\d+[.)]|[-*•])\s+/u, ""))}</li>
      ));
      blocks.push(kind === "ol"
        ? <ol key={key} className="list-decimal space-y-1 pl-6" start={Number.parseInt(group[0], 10)}>{items}</ol>
        : <ul key={key} className={group.every((line) => line.startsWith("☐")) ? "list-none space-y-1 pl-1" : "list-disc space-y-1 pl-6"}>{items}</ul>);
    } else {
      blocks.push(<p key={key} className="whitespace-pre-line">{inline(group.join("\n"))}</p>);
    }
  }
  return <div className={`space-y-4 [overflow-wrap:anywhere] ${className ?? ""}`}>{blocks}</div>;
}
