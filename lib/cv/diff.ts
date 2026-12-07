/**
 * Word-by-word diff (SPEC §L.3: "a diff view … shows changes word by word").
 * Myers-style LCS on tokens (words and whitespace runs), with a size cap so a
 * huge source can't stall the server; beyond the cap it falls back to lines.
 */

export type DiffPart = { type: "same" | "added" | "removed"; text: string };

const MAX_TOKENS = 6000;

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function lcsDiff(a: string[], b: string[]): DiffPart[] {
  const n = a.length;
  const m = b.length;
  // dp over suffixes, using Uint32Array rows to keep memory linear per row.
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const out: DiffPart[] = [];
  const push = (type: DiffPart["type"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < n) push("removed", a[i++]);
  while (j < m) push("added", b[j++]);
  return out;
}

export function wordDiff(before: string, after: string): DiffPart[] {
  if (before === after) return [{ type: "same", text: before }];
  let a = tokenize(before);
  let b = tokenize(after);
  // Trim the common prefix and suffix first: most edits are local.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const prefix = a.slice(0, start).join("");
  const suffix = a.slice(endA).join("");
  a = a.slice(start, endA);
  b = b.slice(start, endB);
  let middle: DiffPart[];
  if (a.length * b.length > MAX_TOKENS * MAX_TOKENS / 4 || a.length > MAX_TOKENS || b.length > MAX_TOKENS) {
    const la = a.join("").split(/(?<=\n)/);
    const lb = b.join("").split(/(?<=\n)/);
    middle = la.length * lb.length > 4_000_000 ? [{ type: "removed", text: a.join("") }, { type: "added", text: b.join("") }] : lcsDiff(la, lb);
  } else middle = lcsDiff(a, b);
  return [...(prefix ? [{ type: "same" as const, text: prefix }] : []), ...middle, ...(suffix ? [{ type: "same" as const, text: suffix }] : [])];
}

export function diffStats(parts: DiffPart[]): { added: number; removed: number } {
  const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
  return parts.reduce((acc, p) => (p.type === "added" ? { ...acc, added: acc.added + words(p.text) } : p.type === "removed" ? { ...acc, removed: acc.removed + words(p.text) } : acc), { added: 0, removed: 0 });
}
