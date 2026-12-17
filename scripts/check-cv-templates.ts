/**
 * Compiles every built-in CV template (and a statement) with awkward profile data
 * against a running LaTeX worker. Used by CI; also handy after changing templates:
 *
 *   LATEX_WORKER_URL=http://localhost:8080 LATEX_WORKER_SECRET=... pnpm tsx scripts/check-cv-templates.ts
 */
import { CV_TEMPLATES } from "../lib/cv/constants";
import { renderCvTemplate, type CvData } from "../lib/cv/templates";
import { markdownToLatex } from "../lib/statements/latex";

const sample: CvData = {
  name: "José Müller-Łódź O'Brien",
  email: "jose_m+cv@example.org",
  location: "Lahore, Pakistan",
  links: [
    { label: "GitHub", url: "https://github.com/jose_m" },
    { label: "Google Scholar", url: "https://scholar.google.com/citations?user=AbC_123&hl=en#top" },
    { label: "Bad", url: "javascript:alert(1)" },
  ],
  summary: "Research on α-synuclein & β-amyloid (≥ 95% accuracy, p < 0.05); 100% of $5k grant used. C++ / C# / R_lang ~ \"quotes\" — en–dash… {braces} \\backslash ^caret | pipe. ✓ 🎓 محمد 王",
  education: [
    { degree: "MSc, Computer Science", institution: "Universität Zürich, Switzerland", dates: "2021 – present", details: ["GPA 3.9/4.0", "Thesis: Δ-learning for NLP × vision"] },
    { degree: "BS, Software Engineering", institution: "NUML, Pakistan", dates: "2016 – 2020", details: [] },
  ],
  experience: [
    { title: "Research Assistant", organisation: "AI Lab #3 & Co.", location: "Islamabad", dates: "2020 – 2021", bullets: ["Built a 10× faster pipeline (±2%)", "Wrote 50_000 lines of code at 25°C for €0", "Used tools: Python, PyTorch, LaTeX"] },
    { title: "Intern", organisation: "Startup", location: "", dates: "2019", bullets: [] },
  ],
  projects: [{ title: "IoT intrusion detection", role: "Lead", dates: "2022", bullets: ["Detected 98.7% of attacks → deployed"], tags: ["Python", "C++", "ML_ops"] }],
  publications: [{ text: "Müller J., Smith A. Δ-networks for x² + y² ≤ r². NeurIPS. 2023. (under review)" }],
  skills: [
    { group: "Programming", items: ["Python", "C++", "C#", "R"] },
    { group: "Tools", items: ["Git", "Docker", "LaTeX"] },
  ],
  awards: [{ text: "Fully funded scholarship, HEC, 2021, PKR 1,000,000" }],
  tests: [{ text: "IELTS: 8.0 (L 8.5, R 8, W 7, S 7.5)" }],
  languages: ["English (C2)", "Urdu (native)", "Deutsch (B1)"],
};

const empty: CvData = { name: "", email: null, location: null, links: [], summary: null, education: [], experience: [], projects: [], publications: [], skills: [], awards: [], tests: [], languages: [] };

async function compile(label: string, text: string): Promise<boolean> {
  const url = process.env.LATEX_WORKER_URL ?? "http://localhost:8080";
  const res = await fetch(new URL("/compile", url), {
    method: "POST",
    headers: { "content-type": "application/json", "x-worker-secret": process.env.LATEX_WORKER_SECRET ?? "" },
    body: JSON.stringify({ main: "main.tex", engine: "pdflatex", files: { "main.tex": { text } } }),
  });
  const body = (await res.json()) as { ok?: boolean; pdfBase64?: string; error?: string; errors?: string[]; durationMs?: number };
  const pdf = body.ok && body.pdfBase64 ? Buffer.from(body.pdfBase64, "base64") : null;
  if (pdf && pdf.subarray(0, 4).toString() === "%PDF") {
    console.log(`ok   ${label} (${pdf.length} bytes, ${body.durationMs} ms)`);
    return true;
  }
  console.log(`FAIL ${label}: ${body.error}\n${(body.errors ?? []).join("\n")}`);
  console.log(`::error title=CV template ${label} does not compile::${(body.error ?? "").replace(/\n/g, " ")} ${(body.errors ?? []).join(" | ").replace(/\n/g, " ")}`);
  return false;
}

async function main() {
  let ok = true;
  for (const t of CV_TEMPLATES) {
    ok = (await compile(`${t} (full profile)`, renderCvTemplate(t, sample))) && ok;
    ok = (await compile(`${t} (empty profile)`, renderCvTemplate(t, empty))) && ok;
  }
  const statement = [
    "# Why this programme",
    "I study **α-synuclein** and *β-amyloid* at 25°C — with ≥ 95% accuracy & 100% effort.",
    "",
    "## Plans",
    "- First: build a 10× faster model (C++ / C#)",
    "- Second: publish at NeurIPS {2025} with $0 budget ~ \\maybe",
    "",
    "Unclosed **bold and *italic. Done… ✓ 🎓",
  ].join("\n");
  ok = (await compile("statement", markdownToLatex("Statement of purpose: MSc AI & ML", statement, "José Müller"))) && ok;
  process.exit(ok ? 0 : 1);
}

void main();
