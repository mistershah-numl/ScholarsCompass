import "server-only";
import { CURRENCIES } from "@/lib/constants";
import { createPrivateOpportunity, findCatalogByKeys, formKeys, saveOpportunity, updateTracking } from "@/lib/opportunities";
import { OPPORTUNITY_TYPES } from "@/lib/opportunities/constants";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { opportunityFormSchema } from "@/lib/opportunities/schemas";
import { createPrivateProfessor, findCatalogProfessor, ProfessorError, saveProfessor, updateOutreach } from "@/lib/professors";
import { professorFormSchema } from "@/lib/professors/schemas";
import { COUNTRY_OPTIONS, isCountryCode } from "@/lib/profile/reference";
import type { ReadPage } from "@/lib/net/page-reader";
import { splitList, type ImportKind } from "./csv";

/**
 * Spreadsheet import (SPEC §O.2). Each row is validated like the hand-add form,
 * deduplicated against the user's own items and the catalog, and created as a
 * private item marked "imported" and unverified until re-checked. No page is
 * fetched during an import; emails stay "unverified" until checked.
 */

export type ImportReport = { created: number; merged: number; skipped: { row: number; reason: string }[] };
export const MAX_IMPORT_ROWS = 500;

const noFetch: ReadPage = async (url) => ({ ok: false, url, reason: "network", message: "Not checked during import." });

function country(v: string | undefined): string {
  const s = (v ?? "").trim();
  if (!s) return "";
  if (s.length === 2 && isCountryCode(s.toUpperCase())) return s.toUpperCase();
  return COUNTRY_OPTIONS.find((c) => c.label.toLowerCase() === s.toLowerCase())?.value ?? "";
}

function oppType(v: string | undefined): (typeof OPPORTUNITY_TYPES)[number] {
  const s = (v ?? "").toLowerCase().replace(/[^a-z]+/g, "_");
  const hit = OPPORTUNITY_TYPES.find((t) => t === s || s.includes(t) || (t === "funded_position" && /position|phd|ra\b/.test(s)));
  return hit ?? "program";
}

const firstError = (issues: { path: PropertyKey[]; message: string }[]) => (issues[0] ? `${issues[0].path.join(".") || "row"}: ${issues[0].message}` : "Invalid row");

export async function importRows(userId: string, kind: ImportKind, rows: Record<string, string>[]): Promise<ImportReport> {
  const report: ImportReport = { created: 0, merged: 0, skipped: [] };
  for (const [i, r] of rows.slice(0, MAX_IMPORT_ROWS).entries()) {
    const rowNo = i + 2; // header is row 1
    try {
      if (kind === "opportunities") {
        const deadline = /^\d{4}-\d{2}-\d{2}$/.test(r.deadline ?? "") ? [{ label: "", date: r.deadline, time: "" }] : [];
        const cur = (r.stipendCurrency ?? "").trim().toUpperCase();
        const parsed = opportunityFormSchema.safeParse({
          ...opportunityFormDefaults(null),
          title: r.title ?? "",
          officialUrl: r.officialUrl ?? "",
          type: oppType(r.type),
          institution: r.institution ?? "",
          country: country(r.country),
          city: r.city ?? "",
          topics: splitList(r.topics).slice(0, 20),
          deadlines: deadline,
          stipendAmount: (r.stipendAmount ?? "").replace(/[^\d.]/g, ""),
          stipendCurrency: (CURRENCIES as readonly string[]).includes(cur) ? cur : "",
        });
        if (!parsed.success) {
          report.skipped.push({ row: rowNo, reason: firstError(parsed.error.issues) });
          continue;
        }
        const keys = formKeys(parsed.data);
        const [catalog] = await findCatalogByKeys([keys.dedupKey], keys.urlKey ? [keys.urlKey] : []);
        let id: string;
        if (catalog) {
          id = catalog.id;
          report.merged++;
        } else {
          const created = await createPrivateOpportunity(userId, parsed.data, { via: "import" });
          id = created.id;
          if (created.existed) report.merged++;
          else report.created++;
        }
        const { savedId, already } = await saveOpportunity(userId, id);
        // Notes only go onto a newly saved item, so an import never overwrites existing tracking.
        if (!already && r.notes?.trim()) await updateTracking(userId, savedId, { notes: r.notes.trim().slice(0, 4000) });
      } else {
        const parsed = professorFormSchema.safeParse({
          fullName: r.fullName ?? "",
          university: r.university ?? "",
          profileUrl: r.profileUrl ?? "",
          title: "unknown",
          department: r.department ?? "",
          lab: "",
          labUrl: "",
          country: country(r.country),
          city: "",
          researchAreas: splitList(r.researchAreas).slice(0, 15),
          researchSummary: "",
          emails: r.email?.trim() ? [r.email.trim()] : [],
          supervisionLanguages: [],
          applicationInstructions: "",
          doNotEmail: false,
        });
        if (!parsed.success) {
          report.skipped.push({ row: rowNo, reason: firstError(parsed.error.issues) });
          continue;
        }
        const catalog = await findCatalogProfessor({ fullName: parsed.data.fullName, university: parsed.data.university, profileUrl: parsed.data.profileUrl, openalexId: null, orcid: null, movedFrom: null });
        let id: string;
        if (catalog) {
          id = catalog.id;
          report.merged++;
        } else {
          const created = await createPrivateProfessor(userId, parsed.data, noFetch, { via: "import" });
          id = created.id;
          if (created.existed) report.merged++;
          else report.created++;
        }
        const { outreachId, already } = await saveProfessor(userId, id);
        if (!already && r.notes?.trim()) await updateOutreach(userId, outreachId, { priority: "", followUpAt: "", nextAction: "", notes: r.notes.trim().slice(0, 4000) });
      }
    } catch (error) {
      if (error instanceof ProfessorError) report.skipped.push({ row: rowNo, reason: error.message });
      else throw error;
    }
  }
  if (rows.length > MAX_IMPORT_ROWS) report.skipped.push({ row: MAX_IMPORT_ROWS + 2, reason: `Only the first ${MAX_IMPORT_ROWS} rows are imported at once.` });
  return report;
}
