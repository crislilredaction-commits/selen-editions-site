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
  if (/^>\s*/u.test(line)) return "quote";
  if (/^#{1,6}\s+/u.test(line)) return "heading";
  return "p";
}

function tableCells(line: string) {
  return line.slice(1, -1).split("|").map((cell) => cell.trim());
}

function tableWidth(lines: string[], i: number) {
  if (!/^\|.+\|$/u.test(lines[i]) || !/^\|.+\|$/u.test(lines[i + 1] ?? "")) return 0;
  const header = tableCells(lines[i]);
  const separator = tableCells(lines[i + 1]);
  return header.length > 1 && header.length === separator.length && separator.every((cell) => /^:?-{3,}:?$/u.test(cell))
    ? header.length : 0;
}

export default function GazetteProse({ text, className }: { text: string; className?: string }) {
  const lines = text.split(/\r?\n/u).map((line) => line.trim());
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    if (!lines[i]) { i++; continue; }
    const key = i;
    const width = tableWidth(lines, i);
    if (width) {
      const header = tableCells(lines[i]);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && /^\|.+\|$/u.test(lines[i])) {
        const cells = tableCells(lines[i]);
        if (cells.length !== width) break;
        rows.push(cells);
        i++;
      }
      blocks.push(
        <div key={key} role="region" aria-label="Tableau de l’article" tabIndex={0} className="w-full overflow-x-auto rounded-sm border border-[#b28a62]/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8a4b24]">
          <table className={width > 2 ? "w-full min-w-[28rem] border-collapse text-sm" : "w-full table-fixed border-collapse text-sm"}>
            <thead className="bg-[#efe3cf] text-[#3e2a1f]">
              <tr>{header.map((cell, n) => <th key={n} scope="col" className="px-3 py-2 text-left align-top">{inline(cell)}</th>)}</tr>
            </thead>
            <tbody>{rows.map((row, n) => (
              <tr key={n} className="border-t border-[#b28a62]/30 odd:bg-white/30">
                {row.map((cell, col) => <td key={col} className="px-3 py-2 align-top">{inline(cell)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    const kind = blockKind(lines[i]);
    if (kind === "heading") {
      blocks.push(<h3 key={key} className="text-lg font-semibold">{inline(lines[i++].replace(/^#+\s+/u, ""))}</h3>);
      continue;
    }
    const group: string[] = [];
    while (i < lines.length && lines[i] && !tableWidth(lines, i) && blockKind(lines[i]) === kind) group.push(lines[i++]);
    if (kind === "ol" || kind === "ul") {
      const items = group.map((line, n) => (
        <li key={n}>{line.startsWith("☐") ? inline(line) : inline(line.replace(/^(?:\d+[.)]|[-*•])\s+/u, ""))}</li>
      ));
      blocks.push(kind === "ol"
        ? <ol key={key} className="list-decimal space-y-1 pl-6" start={Number.parseInt(group[0], 10)}>{items}</ol>
        : <ul key={key} className={group.every((line) => line.startsWith("☐")) ? "list-none space-y-1 pl-1" : "list-disc space-y-1 pl-6"}>{items}</ul>);
    } else if (kind === "quote") {
      const quotation = group.map((line) => line.replace(/^>\s*/u, "")).join("\n");
      blocks.push(
        <blockquote key={key} className="border-l-2 border-[#b28a62] bg-white/30 px-4 py-2 italic">
          <p className="whitespace-pre-line">{inline(quotation)}</p>
        </blockquote>,
      );
    } else {
      blocks.push(<p key={key} className="whitespace-pre-line">{inline(group.join("\n"))}</p>);
    }
  }
  return <div className={`space-y-4 [overflow-wrap:anywhere] ${className ?? ""}`}>{blocks}</div>;
}
