import "server-only";
import { safeFetch } from "@/lib/net/safe-fetch";
import type { PublicationEntry } from "@/lib/db/schema";

/**
 * Publication import for the profile (SPEC §D.2, §O.2): from an ORCID iD (public
 * works list) or a DOI (Crossref). The user reviews the list before anything is
 * added; nothing is saved here.
 */

export class PublicationImportError extends Error {}

const ORCID_RE = /^(\d{4}-){3}\d{3}[\dX]$/;
const DOI_RE = /^10\.\d{4,9}\/\S+$/;

export function normaliseOrcid(v: string): string | null {
  const id = v.trim().replace(/^https?:\/\/(www\.)?orcid\.org\//i, "").toUpperCase();
  return ORCID_RE.test(id) ? id : null;
}

export function normaliseDoi(v: string): string | null {
  const doi = v.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  return DOI_RE.test(doi) ? doi : null;
}

export function mapWorkType(t: string | null | undefined): PublicationEntry["type"] {
  const s = (t ?? "").toLowerCase().replace(/_/g, "-");
  if (/journal/.test(s)) return "journal";
  if (/proceedings|conference/.test(s)) return "conference";
  if (/preprint|posted-content|working-paper/.test(s)) return "preprint";
  if (/dissertation|thesis/.test(s)) return "thesis";
  if (/patent/.test(s)) return "patent";
  return "other";
}

async function getJson(url: string): Promise<unknown> {
  const r = await safeFetch(url, { accept: "application/json", timeoutMs: 15_000, maxBytes: 5 * 1024 * 1024 });
  if (r.status === 404) throw new PublicationImportError("Not found. Check the identifier.");
  if (r.status !== 200) throw new PublicationImportError("The service did not answer. Try again later.");
  try {
    return JSON.parse(r.body);
  } catch {
    throw new PublicationImportError("The service sent an unreadable answer.");
  }
}

type OrcidWorks = {
  group?: {
    "work-summary"?: {
      title?: { title?: { value?: string } };
      type?: string;
      "publication-date"?: { year?: { value?: string } } | null;
      "journal-title"?: { value?: string } | null;
      url?: { value?: string } | null;
      "external-ids"?: { "external-id"?: { "external-id-type"?: string; "external-id-value"?: string }[] };
    }[];
  }[];
};

export function parseOrcidWorks(json: OrcidWorks): PublicationEntry[] {
  return (json.group ?? []).flatMap((g) => {
    const w = g["work-summary"]?.[0];
    const title = w?.title?.title?.value?.trim();
    if (!w || !title) return [];
    const doi = w["external-ids"]?.["external-id"]?.find((x) => x["external-id-type"] === "doi")?.["external-id-value"];
    return [
      {
        type: mapWorkType(w.type),
        title: title.slice(0, 300),
        authors: "",
        venue: w["journal-title"]?.value?.slice(0, 200) ?? "",
        year: w["publication-date"]?.year?.value ?? "",
        url: doi ? `https://doi.org/${doi}` : (w.url?.value ?? ""),
        status: "published",
      },
    ];
  });
}

type CrossrefWork = { message?: { title?: string[]; author?: { given?: string; family?: string; name?: string }[]; "container-title"?: string[]; issued?: { "date-parts"?: number[][] }; type?: string; DOI?: string; URL?: string } };

export function parseCrossref(json: CrossrefWork): PublicationEntry | null {
  const m = json.message;
  const title = m?.title?.[0]?.trim();
  if (!m || !title) return null;
  const authors = (m.author ?? []).map((a) => a.name ?? [a.given, a.family].filter(Boolean).join(" ")).filter(Boolean);
  return {
    type: mapWorkType(m.type),
    title: title.slice(0, 300),
    authors: (authors.length > 8 ? [...authors.slice(0, 8), "et al."] : authors).join(", ").slice(0, 500),
    venue: m["container-title"]?.[0]?.slice(0, 200) ?? "",
    year: String(m.issued?.["date-parts"]?.[0]?.[0] ?? ""),
    url: m.DOI ? `https://doi.org/${m.DOI}` : (m.URL ?? ""),
    status: "published",
  };
}

export async function importFromOrcid(orcid: string): Promise<PublicationEntry[]> {
  const id = normaliseOrcid(orcid);
  if (!id) throw new PublicationImportError("Enter an ORCID iD like 0000-0002-1825-0097.");
  return parseOrcidWorks((await getJson(`https://pub.orcid.org/v3.0/${id}/works`)) as OrcidWorks).slice(0, 100);
}

export async function importFromDoi(doi: string): Promise<PublicationEntry[]> {
  const id = normaliseDoi(doi);
  if (!id) throw new PublicationImportError("Enter a DOI like 10.1145/3292500.3330701.");
  const p = parseCrossref((await getJson(`https://api.crossref.org/works/${encodeURIComponent(id)}`)) as CrossrefWork);
  return p ? [p] : [];
}
