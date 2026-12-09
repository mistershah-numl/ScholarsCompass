/** CSV import helpers (SPEC §O.2). Pure: safe in client components. */

/** RFC 4180-style parsing: quoted fields, doubled quotes, commas/semicolons/tabs, CRLF, a UTF-8 BOM. */
export function parseCsv(text: string, maxRows = 1000): { headers: string[]; rows: string[][] } {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.indexOf("\n") >= 0 ? src.indexOf("\n") : src.length);
  const delim = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
      continue;
    }
    if (c === '"' && field === "") quoted = true;
    else if (c === delim) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((x) => x.trim())) out.push(row);
      row = [];
      if (out.length > maxRows) break;
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    if (row.some((x) => x.trim())) out.push(row);
  }
  const [headers = [], ...rows] = out;
  return { headers: headers.map((h) => h.trim()), rows: rows.slice(0, maxRows).map((r) => headers.map((_, i) => (r[i] ?? "").trim())) };
}

export type ImportKind = "opportunities" | "professors";
export type ImportField = { key: string; label: string; required?: boolean; aliases: string[] };

export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  opportunities: [
    { key: "title", label: "Title", required: true, aliases: ["title", "program", "programme", "name", "position", "scholarship"] },
    { key: "officialUrl", label: "Official link", required: true, aliases: ["url", "link", "website", "official url", "official link", "page"] },
    { key: "type", label: "Type", aliases: ["type", "kind", "category"] },
    { key: "institution", label: "University or institution", aliases: ["university", "institution", "school", "provider"] },
    { key: "country", label: "Country", aliases: ["country"] },
    { key: "city", label: "City", aliases: ["city", "location"] },
    { key: "deadline", label: "Deadline (YYYY-MM-DD)", aliases: ["deadline", "due", "due date", "closing date"] },
    { key: "topics", label: "Topics (separated by ;)", aliases: ["topics", "field", "fields", "area", "areas", "subject"] },
    { key: "stipendAmount", label: "Stipend amount", aliases: ["stipend", "funding amount", "amount", "salary"] },
    { key: "stipendCurrency", label: "Stipend currency", aliases: ["currency"] },
    { key: "notes", label: "My notes", aliases: ["notes", "note", "comments", "comment"] },
  ],
  professors: [
    { key: "fullName", label: "Full name", required: true, aliases: ["name", "full name", "professor", "supervisor"] },
    { key: "university", label: "University", required: true, aliases: ["university", "institution", "school"] },
    { key: "profileUrl", label: "Profile link", required: true, aliases: ["url", "link", "profile", "profile url", "website", "page"] },
    { key: "email", label: "Email", aliases: ["email", "e-mail", "mail"] },
    { key: "department", label: "Department", aliases: ["department", "dept", "faculty"] },
    { key: "country", label: "Country", aliases: ["country"] },
    { key: "researchAreas", label: "Research areas (separated by ;)", aliases: ["research", "areas", "research areas", "topics", "interests", "field"] },
    { key: "notes", label: "My notes", aliases: ["notes", "note", "comments", "comment", "status"] },
  ],
};

/** Best-guess column for each field from the header names. */
export function guessMapping(kind: ImportKind, headers: string[]): Record<string, number | null> {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const used = new Set<number>();
  const out: Record<string, number | null> = {};
  for (const f of IMPORT_FIELDS[kind]) {
    let found: number | null = null;
    for (const alias of f.aliases) {
      const i = headers.findIndex((h, idx) => !used.has(idx) && norm(h) === alias);
      if (i >= 0) {
        found = i;
        break;
      }
    }
    if (found === null) {
      const i = headers.findIndex((h, idx) => !used.has(idx) && f.aliases.some((a) => norm(h).includes(a)));
      if (i >= 0) found = i;
    }
    if (found !== null) used.add(found);
    out[f.key] = found;
  }
  return out;
}

export const splitList = (v: string | undefined) =>
  (v ?? "")
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);
