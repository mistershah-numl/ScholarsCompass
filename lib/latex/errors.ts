import type { ReadableError } from "@/lib/cv/constants";

/**
 * Turn a TeX log into readable errors with a line number and a plain
 * explanation (SPEC §L.5). Missing packages and fonts get an actionable
 * message, because no AI repair can install them.
 */

const KNOWN: { re: RegExp; message: (m: RegExpMatchArray) => string; hint: string }[] = [
  {
    re: /LaTeX Error: File `([^']+)\.(sty|cls)' not found/,
    message: (m) => `Package \`${m[1]}\` is not installed on this server.`,
    hint: "Remove it, or ask the administrator to add it to the LaTeX worker.",
  },
  {
    re: /LaTeX Error: File `([^']+)' not found/,
    message: (m) => `The file \`${m[1]}\` is missing.`,
    hint: "Upload it with your project, or remove the line that includes it.",
  },
  { re: /Undefined control sequence/, message: () => "A command is not defined.", hint: "Check the spelling, or load the package that defines it." },
  { re: /Missing \$ inserted/, message: () => "A math symbol is used outside math mode.", hint: "Escape characters like _ and ^ as \\_ and \\^, or wrap the expression in $…$." },
  { re: /Missing \} inserted|Extra \}, or forgotten|Too many \}'s/, message: () => "Braces { } don't match.", hint: "Check that every { has a matching }." },
  { re: /Runaway argument/, message: () => "An argument is not closed.", hint: "A { or a command argument is missing its closing }." },
  { re: /LaTeX Error: \\begin\{([^}]+)\} on input line (\d+) ended by \\end\{([^}]+)\}/, message: (m) => `\\begin{${m[1]}} is closed by \\end{${m[3]}}.`, hint: "Make each environment end with its own \\end." },
  { re: /LaTeX Error: Environment ([^\s]+) undefined/, message: (m) => `The environment \`${m[1]}\` is not defined.`, hint: "Load the package that defines it, or use a standard environment." },
  { re: /Misplaced alignment tab character &/, message: () => "An & is used outside a table.", hint: "Write \\& for an ampersand in text." },
  { re: /You can't use `macro parameter character #'/, message: () => "A # is used in text.", hint: "Write \\# for a hash sign." },
  { re: /Font .* not loadable|fontspec error: "font-not-found"|The font "([^"]+)" cannot be found/, message: () => "A font is not available on this server.", hint: "Use a standard font, or compile with pdflatex instead of XeLaTeX/LuaLaTeX." },
  { re: /Emergency stop|Fatal error occurred/, message: () => "LaTeX stopped at the first error.", hint: "Fix the error above it and compile again." },
  { re: /exceeded \d+ s and was stopped/, message: () => "Compilation took too long and was stopped.", hint: "Remove large images or loops, then try again." },
];

export function explainLog(log: string, firstError?: string | null): ReadableError[] {
  const out: ReadableError[] = [];
  const seen = new Set<string>();
  const lines = log.split(/\r?\n/);
  for (let i = 0; i < lines.length && out.length < 10; i++) {
    const l = lines[i];
    const fileLine = l.match(/^(?:\.\/)?([^:\s]+\.tex):(\d+):\s*(.*)$/);
    const bang = l.startsWith("!");
    if (!fileLine && !bang && !/LaTeX Error|exceeded \d+ s/.test(l)) continue;
    const text = [l, lines[i + 1] ?? "", lines[i + 2] ?? ""].join("\n");
    let line: number | null = fileLine ? Number(fileLine[2]) : null;
    if (line === null) {
      const at = text.match(/^l\.(\d+)/m) ?? lines.slice(i, i + 14).join("\n").match(/^l\.(\d+)/m);
      if (at) line = Number(at[1]);
    }
    const known = KNOWN.find((k) => k.re.test(text));
    const message = known ? known.message(text.match(known.re)!) : (fileLine?.[3] || l.replace(/^!\s*/, "")).slice(0, 200);
    const key = `${message}:${line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ line, file: fileLine?.[1] ?? null, message, hint: known?.hint ?? "Look at this line in the source." });
  }
  if (!out.length && firstError) {
    const known = KNOWN.find((k) => k.re.test(firstError));
    out.push({ line: null, file: null, message: known ? known.message(firstError.match(known.re)!) : firstError.slice(0, 200), hint: known?.hint ?? "Check the log." });
  }
  return out;
}

/** Problems that AI repair cannot fix (missing packages, fonts, timeouts). */
export function unrepairable(errors: ReadableError[]): ReadableError | null {
  return errors.find((e) => /not installed on this server|font is not available|took too long/.test(e.message)) ?? null;
}

/** Overfull boxes and undefined references: shown, never blocking (SPEC §L.5). */
export function extractWarnings(log: string): string[] {
  const out = new Set<string>();
  for (const l of log.split(/\r?\n/)) {
    if (/^Overfull \\hbox/.test(l)) out.add("Some lines are too wide for the page (overfull box).");
    else if (/^LaTeX Warning: Reference .* undefined/.test(l)) out.add("Some references are undefined.");
    else if (/^LaTeX Warning: Citation .* undefined/.test(l)) out.add("Some citations are undefined.");
    else if (/^LaTeX Font Warning/.test(l)) out.add("A font was substituted.");
  }
  return [...out].slice(0, 10);
}
