"use client";

import { Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { IMPORT_FIELDS, guessMapping, parseCsv, type ImportKind } from "@/lib/import/csv";
import { importRowsAction } from "@/app/dashboard/import/actions";

type Report = { created: number; merged: number; skipped: { row: number; reason: string }[] };

/** CSV import: pick a file, map columns (pre-guessed), preview, import, see the report (SPEC §O.2). */
export function ImportWizard() {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [kind, setKind] = useState<ImportKind>("opportunities");
  const [csv, setCsv] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [pending, start] = useTransition();
  const fields = IMPORT_FIELDS[kind];
  const missing = fields.filter((f) => f.required && (mapping[f.key] ?? null) === null);
  const records = (csv?.rows ?? []).map((r) => Object.fromEntries(fields.flatMap((f) => (mapping[f.key] !== null && mapping[f.key] !== undefined ? [[f.key, r[mapping[f.key]!] ?? ""]] : []))));

  async function load(file: File) {
    setError(null);
    setReport(null);
    if (file.size > 5 * 1024 * 1024) return setError("The file is larger than 5 MB.");
    const parsed = parseCsv(await file.text(), 500);
    if (!parsed.headers.length || !parsed.rows.length) return setError("The file has no rows. Save your spreadsheet as CSV with a header row.");
    setCsv({ name: file.name, ...parsed });
    setMapping(guessMapping(kind, parsed.headers));
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          What are you importing?
          <NativeSelect
            value={kind}
            onChange={(e) => {
              const k = e.target.value as ImportKind;
              setKind(k);
              setReport(null);
              if (csv) setMapping(guessMapping(k, csv.headers));
            }}
          >
            <option value="opportunities">Opportunities (programs, scholarships, positions)</option>
            <option value="professors">Professors</option>
          </NativeSelect>
        </label>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          aria-label="CSV file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
        <Button variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload aria-hidden="true" /> {csv ? "Choose another CSV" : "Choose a CSV file"}
        </Button>
        {csv ? (
          <span className="text-sm text-muted-foreground">
            {csv.name}: {csv.rows.length} row{csv.rows.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {csv ? (
        <>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Match your columns</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map((f) => (
                <label key={f.key} className="grid gap-1 text-sm">
                  <span>
                    {f.label}
                    {f.required ? <span className="text-destructive"> *</span> : null}
                  </span>
                  <NativeSelect value={mapping[f.key] ?? ""} onChange={(e) => setMapping((m) => ({ ...m, [f.key]: e.target.value === "" ? null : Number(e.target.value) }))}>
                    <option value="">Not in my file</option>
                    {csv.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2">
            <h2 className="text-sm font-medium">Preview (first 5 rows)</h2>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-muted/50 text-left">
                    {fields
                      .filter((f) => mapping[f.key] !== null && mapping[f.key] !== undefined)
                      .map((f) => (
                        <th key={f.key} className="px-2 py-1 font-medium">
                          {f.label}
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody>
                  {records.slice(0, 5).map((r, i) => (
                    <tr key={i} className="border-t">
                      {fields
                        .filter((f) => mapping[f.key] !== null && mapping[f.key] !== undefined)
                        .map((f) => (
                          <td key={f.key} className="max-w-56 truncate px-2 py-1">
                            {r[f.key]}
                          </td>
                        ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={pending || missing.length > 0}
              onClick={() =>
                start(async () => {
                  const r = await importRowsAction(kind, records);
                  if (!r.ok) return setError(r.error);
                  setReport(r.data);
                })
              }
            >
              {pending ? "Importing…" : `Import ${records.length} row${records.length === 1 ? "" : "s"}`}
            </Button>
            {missing.length ? <span className="text-sm text-destructive">Match: {missing.map((f) => f.label).join(", ")}</span> : null}
          </div>
        </>
      ) : null}
      {report ? (
        <div role="status" className="grid gap-2 rounded-lg border p-4 text-sm">
          <p className="font-medium">
            {report.created} created · {report.merged} matched items already on the site or in your list · {report.skipped.length} skipped
          </p>
          {report.skipped.length ? (
            <ul className="grid max-h-48 gap-0.5 overflow-y-auto text-muted-foreground">
              {report.skipped.map((s, i) => (
                <li key={i}>
                  Row {s.row}: {s.reason}
                </li>
              ))}
            </ul>
          ) : null}
          <p>
            Find them in{" "}
            <Link href={kind === "opportunities" ? "/dashboard/applications" : "/dashboard/professors?tab=to_contact"} className="underline underline-offset-4">
              {kind === "opportunities" ? "Applications" : "Professors → To contact"}
            </Link>
            . Imported items are private and unverified until you re-check them.
          </p>
        </div>
      ) : null}
    </div>
  );
}
