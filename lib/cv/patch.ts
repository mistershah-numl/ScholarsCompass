/** Apply exact find/replace edits (AI repair, SPEC §L.5). Each `find` must occur exactly once; otherwise nothing is applied. */
export function applyEdits(text: string, edits: { find: string; replace: string }[]): string | null {
  let out = text;
  for (const e of edits) {
    const first = out.indexOf(e.find);
    if (first < 0 || out.indexOf(e.find, first + 1) >= 0) return null;
    out = out.slice(0, first) + e.replace + out.slice(first + e.find.length);
  }
  return out;
}
