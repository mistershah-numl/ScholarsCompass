/**
 * Phase 8 exit check against a real LaTeX worker (runs when LATEX_WORKER_URL and
 * LATEX_WORKER_SECRET are set): every fixture compiles, or fails with a bounded,
 * actionable error.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compileLatex } from "@/lib/latex/compile";
import { explainLog, unrepairable } from "@/lib/latex/errors";

type Case = { name: string; tex: string; expect: { unrepairable: boolean; compiles?: boolean } };
const cases = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/latex/cases.json"), "utf8")) as Case[];
const hasWorker = Boolean(process.env.LATEX_WORKER_URL && process.env.LATEX_WORKER_SECRET);

describe.skipIf(!hasWorker)("LaTeX worker: problematic fixture set", () => {
  it.each(cases.filter((c) => c.name !== "timeout"))("$name", { timeout: 120_000 }, async (c) => {
    const r = await compileLatex({ main: "main.tex", engine: c.name === "missing-font" ? "xelatex" : "pdflatex", files: { "main.tex": { text: c.tex } } });
    if (c.expect.compiles) {
      expect(r.ok).toBe(true);
      return;
    }
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const errors = explainLog(r.log, r.error);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.length).toBeLessThanOrEqual(10);
    expect(errors[0].hint.length).toBeGreaterThan(10);
    if (c.expect.unrepairable) expect(unrepairable(errors)).not.toBeNull();
  });
});
