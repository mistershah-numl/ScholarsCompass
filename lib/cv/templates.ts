import type { CvTemplate } from "./constants";

/**
 * Built-in CV templates (SPEC §L.2), generated from the user's own profile and
 * projects, and editable as LaTeX afterwards. Only standard TeX Live packages.
 * Every user value is escaped, so profile text can never inject TeX commands.
 */

export type CvData = {
  name: string;
  email: string | null;
  location: string | null;
  links: { label: string; url: string }[];
  summary: string | null;
  education: { degree: string; institution: string; dates: string; details: string[] }[];
  experience: { title: string; organisation: string; dates: string; location: string; bullets: string[] }[];
  projects: { title: string; role: string; dates: string; bullets: string[]; tags: string[] }[];
  publications: { text: string }[];
  skills: { group: string; items: string[] }[];
  awards: { text: string }[];
  tests: { text: string }[];
  languages: string[];
};

const MAP: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "&": "\\&",
  "#": "\\#",
  "%": "\\%",
  _: "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
};

/** Escape plain text for LaTeX (also neutralises control characters). */
export function tex(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, "")
    .replace(/[\\{}$&#%_^~<>|]/g, (c) => MAP[c])
    .replace(/"/g, "''")
    .trim();
}

/** A URL inside \href: only http(s)/mailto, with characters that break TeX escaped. */
export function texUrl(url: string): string | null {
  if (!/^(https?:\/\/|mailto:)/i.test(url)) return null;
  return url.replace(/[\\{}\s]/g, "").replace(/[%#&_~$^]/g, (c) => `\\${c}`);
}

const NL = "\n";
const BR = "\\\\";

const list = (items: string[]) => (items.length ? ["\\begin{itemize}", ...items.map((b) => `  \\item ${tex(b)}`), "\\end{itemize}"].join(NL) : "");

function header(d: CvData, centered: boolean): string {
  const email = d.email ? texUrl(`mailto:${d.email}`) : null;
  const contact = [
    email ? `\\href{${email}}{${tex(d.email)}}` : null,
    d.location ? tex(d.location) : null,
    ...d.links.map((l) => {
      const u = texUrl(l.url);
      return u ? `\\href{${u}}{${tex(l.label)}}` : null;
    }),
  ].filter(Boolean) as string[];
  const name = `{\\LARGE\\bfseries ${tex(d.name) || "Your Name"}}`;
  return centered
    ? ["\\begin{center}", `${name}${BR}[4pt]`, contact.join(" \\textbar{} "), "\\end{center}"].join(NL)
    : [`${name}${BR}[2pt]`, contact.join(" \\quad "), "\\medskip"].join(NL);
}

function entry(head: string, right: string, bullets: string[], sub?: string): string {
  const lines = [`${head} \\hfill ${tex(right)}${sub || !bullets.length ? BR : ""}`];
  if (sub) lines.push(`${sub}${bullets.length ? "" : BR}`);
  if (bullets.length) lines.push(list(bullets));
  return lines.join(NL);
}

function body(d: CvData, opts: { section: (title: string) => string; dense: boolean }): string {
  const S = opts.section;
  const gap = opts.dense ? NL : `${NL}\\smallskip${NL}`;
  const parts: string[] = [];
  if (d.summary) parts.push([S("Summary"), tex(d.summary)].join(NL));
  if (d.education.length) parts.push([S("Education"), d.education.map((e) => entry(`\\textbf{${tex(e.degree)}}`, e.dates, e.details, tex(e.institution))).join(gap)].join(NL));
  if (d.experience.length)
    parts.push([S("Experience"), d.experience.map((x) => entry(`\\textbf{${tex(x.title)}}, ${tex(x.organisation)}${x.location ? `, ${tex(x.location)}` : ""}`, x.dates, x.bullets)).join(gap)].join(NL));
  if (d.projects.length)
    parts.push(
      [S("Projects"), d.projects.map((p) => entry(`\\textbf{${tex(p.title)}}${p.role ? ` (${tex(p.role)})` : ""}`, p.dates, p.bullets, p.tags.length ? `\\textit{${tex(p.tags.join(", "))}}` : undefined)).join(gap)].join(NL),
    );
  if (d.publications.length) parts.push([S("Publications"), "\\begin{enumerate}", ...d.publications.map((p) => `  \\item ${tex(p.text)}`), "\\end{enumerate}"].join(NL));
  if (d.skills.length) parts.push([S("Skills"), d.skills.map((s) => `\\textbf{${tex(s.group)}:} ${tex(s.items.join(", "))}`).join(`${BR}${NL}`)].join(NL));
  if (d.tests.length || d.languages.length) parts.push([S("Languages and tests"), [...d.languages.map(tex), ...d.tests.map((t) => tex(t.text))].join(`${BR}${NL}`)].join(NL));
  if (d.awards.length) parts.push([S("Awards"), list(d.awards.map((a) => a.text))].join(NL));
  return parts.join(`${NL}${NL}`);
}

const PREAMBLE: Record<CvTemplate, string[]> = {
  academic: [
    "\\documentclass[11pt,a4paper]{article}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{lmodern}",
    "\\usepackage[margin=2.2cm]{geometry}",
    "\\usepackage{enumitem}",
    "\\usepackage[hidelinks]{hyperref}",
    "\\setlist[itemize]{leftmargin=1.2em,topsep=2pt,itemsep=1pt}",
    "\\setlength{\\parindent}{0pt}",
    "\\pagestyle{empty}",
    "\\newcommand{\\cvsection}[1]{\\par\\bigskip{\\large\\scshape #1}\\par\\vspace{2pt}\\hrule\\medskip}",
  ],
  modern: [
    "\\documentclass[11pt,a4paper]{article}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage[default]{sourcesanspro}",
    "\\usepackage[margin=1.8cm]{geometry}",
    "\\usepackage{enumitem}",
    "\\usepackage{xcolor}",
    "\\usepackage[hidelinks]{hyperref}",
    "\\definecolor{accent}{HTML}{9A6B1F}",
    "\\setlist[itemize]{leftmargin=1.1em,topsep=1pt,itemsep=0pt}",
    "\\setlength{\\parindent}{0pt}",
    "\\pagestyle{empty}",
    "\\newcommand{\\cvsection}[1]{\\par\\medskip{\\color{accent}\\bfseries\\MakeUppercase{#1}}\\par\\vspace{1pt}{\\color{accent}\\hrule}\\smallskip}",
  ],
  compact: [
    "\\documentclass[10pt,a4paper]{article}",
    "\\usepackage[T1]{fontenc}",
    "\\usepackage[utf8]{inputenc}",
    "\\usepackage{lmodern}",
    "\\usepackage[margin=1.5cm]{geometry}",
    "\\usepackage{enumitem}",
    "\\usepackage[hidelinks]{hyperref}",
    "\\setlist[itemize]{leftmargin=1em,topsep=0pt,itemsep=0pt,parsep=0pt}",
    "\\setlength{\\parindent}{0pt}",
    "\\pagestyle{empty}",
    "\\newcommand{\\cvsection}[1]{\\par\\smallskip{\\bfseries #1}\\par\\hrule\\smallskip}",
  ],
};

export function renderCvTemplate(template: CvTemplate, d: CvData): string {
  return [
    ...PREAMBLE[template],
    "\\begin{document}",
    header(d, template === "academic"),
    "",
    body(d, { section: (t) => `\\cvsection{${t}}`, dense: template === "compact" }),
    "\\end{document}",
    "",
  ].join(NL);
}
