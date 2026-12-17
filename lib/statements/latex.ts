import { tex } from "../cv/templates";

/** Markdown → a simple LaTeX letter, for "Export to PDF". Text is escaped; only headings, lists, bold and italics survive. */
export function markdownToLatex(title: string, md: string, author: string): string {
  const inline = (t: string) =>
    tex(t)
      .replace(/\*\*([^*]+)\*\*/g, "\\textbf{$1}")
      .replace(/\*([^*]+)\*/g, "\\emph{$1}");
  const out: string[] = [];
  let inList = false;
  for (const raw of md.split(/\n/)) {
    const line = raw.trimEnd();
    const item = line.match(/^\s*[-*]\s+(.*)$/);
    if (item) {
      if (!inList) out.push("\\begin{itemize}");
      inList = true;
      out.push(`\\item ${inline(item[1])}`);
      continue;
    }
    if (inList) {
      out.push("\\end{itemize}");
      inList = false;
    }
    const h = line.match(/^#{1,3}\s+(.*)$/);
    if (h) out.push(`\\subsection*{${inline(h[1])}}`);
    else out.push(line.trim() ? inline(line) : "");
  }
  if (inList) out.push("\\end{itemize}");
  return [
    "\\documentclass[11pt,a4paper]{article}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{lmodern}",
    "\\usepackage[margin=2.5cm]{geometry}",
    "\\setlength{\\parskip}{0.6em}",
    "\\setlength{\\parindent}{0pt}",
    "\\pagestyle{empty}",
    "\\begin{document}",
    `{\\large\\bfseries ${tex(title)}}\\\\[2pt]`,
    author ? `${tex(author)}` : "",
    "\\medskip",
    "",
    ...out,
    "\\end{document}",
    "",
  ].join("\n");
}
