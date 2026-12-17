import { describe, expect, it } from "vitest";
import { linkAllowed, orderPair } from "@/lib/links/constants";
import { countWords } from "./constants";
import { diffStats, wordDiff } from "./diff";
import { claimsIn, latexToPlain, unsupportedClaims } from "./factcheck";
import { applyEdits } from "./patch";
import { renderCvTemplate, tex, texUrl, type CvData } from "./templates";

const data: CvData = {
  name: "Ada_Lovelace & Co",
  email: "ada@example.com",
  location: "Montréal, Canada",
  links: [
    { label: "GitHub", url: "https://github.com/ada_l" },
    { label: "Evil", url: "javascript:alert(1)" },
  ],
  summary: "Security research, 100% reproducible. \\input{/etc/passwd}",
  education: [{ degree: "BSc, Computer Science", institution: "Example University", dates: "2021 – 2025", details: ["GPA 3.8/4.0"] }],
  experience: [{ title: "Research assistant", organisation: "Lab #1", location: "Montréal", dates: "2024 – present", bullets: ["Built an IDS with F1 0.94", "Cut latency ~30%"] }],
  projects: [{ title: "IoT IDS", role: "Lead", dates: "2024", bullets: ["Detected attacks in real time"], tags: ["PyTorch", "C++"] }],
  publications: [{ text: "A. Lovelace. On engines. 2025." }],
  skills: [{ group: "Languages", items: ["Python", "C"] }],
  awards: [],
  tests: [{ text: "IELTS: 8.0" }],
  languages: ["English (fluent)"],
};

describe("CV templates", () => {
  it("escapes every special character, so profile text can't run TeX", () => {
    expect(tex("a_b & c % d $ e # f { g } h ~ i ^ j \\ k")).toBe("a\\_b \\& c \\% d \\$ e \\# f \\{ g \\} h \\textasciitilde{} i \\textasciicircum{} j \\textbackslash{} k");
    const out = renderCvTemplate("academic", data);
    expect(out).not.toContain("\\input{/etc/passwd}");
    expect(out).toContain("\\textbackslash{}input\\{/etc/passwd\\}");
    expect(out).toContain("Ada\\_Lovelace \\& Co");
    expect(out).toContain("100\\%");
  });

  it("turns symbols pdflatex can't print into TeX, and drops what has no glyph", () => {
    expect(tex("α-synuclein and β cells, Δ = 5")).toBe("$\\alpha$-synuclein and $\\beta$ cells, $\\Delta$ = 5");
    expect(tex("GPA ≥ 3.5 × 2 ± 0.1 → 25°C, €100")).toBe("GPA $\\geq$ 3.5 $\\times$ 2 $\\pm$ 0.1 $\\rightarrow$ 25\\textdegree{}C, \\texteuro{}100");
    expect(tex("2019 – 2021 — “quoted” … • item")).toBe("2019 -- 2021 --- ``quoted'' \\ldots{} \\textbullet{} item");
    expect(tex("José Müller, Łódź, Ştefan")).toBe("José Müller, Łódź, Ştefan");
    expect(tex("Nguyễn ✓ 🎓 محمد 王")).toBe("Nguyen");
    expect(tex("Ωmega Σ Α")).toBe("$\\Omega$mega $\\Sigma$ A");
  });

  it("drops unsafe links and escapes URLs", () => {
    expect(texUrl("javascript:alert(1)")).toBeNull();
    expect(texUrl("https://github.com/ada_l")).toBe("https://github.com/ada\\_l");
    const out = renderCvTemplate("modern", data);
    expect(out).not.toContain("javascript");
    expect(out).toContain("\\href{https://github.com/ada\\_l}{GitHub}");
  });

  it.each(["academic", "modern", "compact"] as const)("%s is a complete document with balanced environments", (t) => {
    const out = renderCvTemplate(t, data);
    expect(out.startsWith("\\documentclass")).toBe(true);
    expect(out).toContain("\\begin{document}");
    expect(out.trim().endsWith("\\end{document}")).toBe(true);
    for (const env of ["itemize", "enumerate", "center"]) {
      expect((out.match(new RegExp(`\\\\begin\\{${env}\\}`, "g")) ?? []).length).toBe((out.match(new RegExp(`\\\\end\\{${env}\\}`, "g")) ?? []).length);
    }
    const opens = (out.match(/(?<!\\)\{/g) ?? []).length;
    const closes = (out.match(/(?<!\\)\}/g) ?? []).length;
    expect(opens).toBe(closes);
  });
});

describe("word diff", () => {
  it("marks added and removed words and keeps the rest", () => {
    const parts = wordDiff("Built an IDS in Python", "Built a fast IDS in Rust");
    expect(parts.filter((p) => p.type === "removed").map((p) => p.text.trim())).toEqual(["an", "Python"]);
    expect(parts.filter((p) => p.type === "added").flatMap((p) => p.text.trim().split(/\s+/))).toEqual(["a", "fast", "Rust"]);
    expect(parts.map((p) => (p.type === "removed" ? "" : p.text)).join("")).toBe("Built a fast IDS in Rust");
    expect(diffStats(parts)).toEqual({ added: 3, removed: 2 });
    expect(wordDiff("same", "same")).toEqual([{ type: "same", text: "same" }]);
  });

  it("stays bounded on large inputs", () => {
    const a = Array.from({ length: 20_000 }, (_, i) => `w${i}`).join(" ");
    const b = a.replace("w10000", "changed");
    const parts = wordDiff(a, b);
    expect(parts.map((p) => (p.type === "removed" ? "" : p.text)).join("")).toBe(b);
  });
});

describe("fact check", () => {
  const base = "\\section{Education} BSc 2021--2025, GPA 3.8/4.0. Built an IDS with F1 0.94 and cut latency 30\\%.";
  it("finds numbers, years, grades and percentages", () => {
    expect(claimsIn("GPA 3.9/4.0 in 2026, 45% faster, see https://x.example").map((c) => c.kind).sort()).toEqual(["grade", "percent", "url", "year"]);
  });

  it("flags only what is not in the sources", () => {
    const out = latexToPlain("BSc 2021--2025, GPA 3.8/4.0. Built an IDS with F1 0.97, cut latency 30\\%, and won the 2024 award with 12 papers.");
    const flagged = unsupportedClaims(out, [latexToPlain(base)]).map((c) => c.text);
    expect(flagged).toEqual(expect.arrayContaining(["0.97", "2024", "12"]));
    expect(flagged).not.toContain("3.8/4.0");
    expect(flagged).not.toContain("30%");
  });
});

describe("repair patches", () => {
  it("applies exact, unique edits only", () => {
    expect(applyEdits("a my_project b", [{ find: "my_project", replace: "my\\_project" }])).toBe("a my\\_project b");
    expect(applyEdits("x x", [{ find: "x", replace: "y" }])).toBeNull();
    expect(applyEdits("abc", [{ find: "zzz", replace: "y" }])).toBeNull();
  });
});

describe("links and words", () => {
  it("allows items ↔ targets and project ↔ project only", () => {
    expect(linkAllowed("project", "opportunity")).toBe(true);
    expect(linkAllowed("professor", "cv_version")).toBe(true);
    expect(linkAllowed("project", "project")).toBe(true);
    expect(linkAllowed("opportunity", "professor")).toBe(false);
    expect(linkAllowed("document", "document")).toBe(false);
  });

  it("stores a pair the same way from both sides", () => {
    const a = { type: "project" as const, id: "b" };
    const b = { type: "opportunity" as const, id: "a" };
    expect(orderPair(a, b)).toEqual(orderPair(b, a));
  });

  it("counts words in Markdown", () => {
    expect(countWords("# Title\n\nI **want** to - study.")).toBe(5);
    expect(countWords("")).toBe(0);
  });
});
