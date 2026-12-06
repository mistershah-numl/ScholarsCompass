import { namesMatch, sameUniversity } from "@/lib/professors/normalize";

/**
 * Scholarly data clients (BP §6A.1 step 6): OpenAlex, Semantic Scholar, DBLP and
 * ORCID public APIs. No Google Scholar scraping. Pure parsing is separated from
 * HTTP so recorded fixtures can drive the tests.
 */

export type ScholarSource = "openalex" | "semantic_scholar" | "dblp" | "orcid";

export type Work = {
  source: Exclude<ScholarSource, "orcid">;
  externalId: string;
  title: string;
  year: number | null;
  venue: string | null;
  url: string | null;
  coauthors: string[];
};

export type AffiliationClaim = {
  university: string;
  country: string | null;
  firstYear: number | null;
  lastYear: number | null;
  /** The source says this is the current affiliation. */
  current: boolean;
  /** The source says this affiliation has ended. */
  ended: boolean;
  source: ScholarSource;
  url: string | null;
};

export type ScholarRecord = {
  source: ScholarSource;
  name: string;
  ids: { openalexId?: string; orcid?: string; semanticScholarId?: string; dblpPid?: string };
  affiliations: AffiliationClaim[];
  topics: string[];
  works: Work[];
  /** Papers in the last three years. */
  recentCount: number;
  profileUrl: string | null;
};

export type ScholarQuery = { name: string; university: string | null; orcid?: string | null };
export type ScholarLookup = (q: ScholarQuery) => Promise<ScholarRecord | null>;
type Fetch = typeof fetch;

const UA = "ScholarCompass/1.0 (academic research assistant)";
const GAP_MS: Record<string, number> = { "api.openalex.org": 120, "api.semanticscholar.org": 1100, "dblp.org": 600, "pub.orcid.org": 250 };
const nextSlot = new Map<string, number>();

async function getJson(url: string, fetchImpl: Fetch, accept = "application/json"): Promise<unknown | null> {
  const host = new URL(url).host;
  const gap = GAP_MS[host] ?? 300;
  const now = Date.now();
  const slot = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, slot + gap);
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  try {
    const res = await fetchImpl(url, { headers: { accept, "user-agent": UA }, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if (!res.ok) return null;
    return accept.includes("json") ? await res.json() : await res.text();
  } catch {
    return null;
  }
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d{4}$/.test(v) ? Number(v) : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function recentSince(now: Date): number {
  return now.getUTCFullYear() - 2;
}

// --- OpenAlex ---------------------------------------------------------------------------------------------

export function parseOpenAlexAuthors(json: unknown): {
  id: string;
  name: string;
  alternatives: string[];
  orcid: string | null;
  worksCount: number;
  lastKnown: { name: string; country: string | null }[];
  affiliations: { name: string; country: string | null; years: number[] }[];
  topics: string[];
}[] {
  return arr(obj(json).results).map((r) => ({
    id: str(r.id).replace("https://openalex.org/", ""),
    name: str(r.display_name),
    alternatives: (Array.isArray(r.display_name_alternatives) ? r.display_name_alternatives : []).map(str).filter(Boolean),
    orcid: str(r.orcid).replace("https://orcid.org/", "") || null,
    worksCount: num(r.works_count) ?? 0,
    lastKnown: arr(r.last_known_institutions).map((i) => ({ name: str(i.display_name), country: str(i.country_code) || null })),
    affiliations: arr(r.affiliations).map((a) => ({
      name: str(obj(a.institution).display_name),
      country: str(obj(a.institution).country_code) || null,
      years: (Array.isArray(a.years) ? a.years : []).map(num).filter((y): y is number => y !== null),
    })),
    topics: arr(r.topics)
      .map((t) => str(t.display_name))
      .filter(Boolean)
      .slice(0, 10),
  }));
}

export function parseOpenAlexWorks(json: unknown, selfName: string): Work[] {
  return arr(obj(json).results).map((w) => {
    const loc = obj(w.primary_location);
    return {
      source: "openalex" as const,
      externalId: str(w.id).replace("https://openalex.org/", ""),
      title: str(w.title) || str(w.display_name),
      year: num(w.publication_year),
      venue: str(obj(loc.source).display_name) || null,
      url: str(w.doi) || str(loc.landing_page_url) || null,
      coauthors: arr(w.authorships)
        .map((a) => str(obj(a.author).display_name))
        .filter((n) => n && !namesMatch(n, selfName))
        .slice(0, 12),
    };
  });
}

async function openAlex(q: ScholarQuery, fetchImpl: Fetch, now: Date): Promise<ScholarRecord | null> {
  const base = "https://api.openalex.org";
  const search = q.orcid ? `${base}/authors?filter=orcid:${encodeURIComponent(q.orcid)}` : `${base}/authors?search=${encodeURIComponent(q.name)}&per-page=10`;
  const authors = parseOpenAlexAuthors(await getJson(search, fetchImpl)).filter((a) => q.orcid || namesMatch(a.name, q.name) || a.alternatives.some((n) => namesMatch(n, q.name)));
  if (!authors.length) return null;
  const atUni = q.university ? authors.filter((a) => a.affiliations.some((x) => sameUniversity(x.name, q.university)) || a.lastKnown.some((x) => sameUniversity(x.name, q.university))) : [];
  // Never guess between namesakes: require the university to match unless only one person has this name.
  const pick = (atUni.length ? atUni : authors.length === 1 || q.orcid ? authors : []).sort((a, b) => b.worksCount - a.worksCount)[0];
  if (!pick) return null;
  const since = recentSince(now);
  const works = parseOpenAlexWorks(
    await getJson(`${base}/works?filter=author.id:${pick.id},from_publication_date:${since}-01-01&sort=publication_date:desc&per-page=25`, fetchImpl),
    pick.name,
  );
  const lastKnown = new Set(pick.lastKnown.map((l) => l.name));
  return {
    source: "openalex",
    name: pick.name,
    ids: { openalexId: pick.id, ...(pick.orcid ? { orcid: pick.orcid } : {}) },
    affiliations: pick.affiliations.map((a) => ({
      university: a.name,
      country: a.country,
      firstYear: a.years.length ? Math.min(...a.years) : null,
      lastYear: a.years.length ? Math.max(...a.years) : null,
      current: lastKnown.has(a.name),
      ended: false,
      source: "openalex" as const,
      url: `https://openalex.org/${pick.id}`,
    })),
    topics: pick.topics,
    works,
    recentCount: works.filter((w) => (w.year ?? 0) >= since).length,
    profileUrl: `https://openalex.org/${pick.id}`,
  };
}

// --- Semantic Scholar -----------------------------------------------------------------------------------------

export function parseS2Authors(json: unknown) {
  return arr(obj(json).data).map((a) => ({
    id: str(a.authorId),
    name: str(a.name),
    affiliations: (Array.isArray(a.affiliations) ? a.affiliations : []).map(str).filter(Boolean),
    paperCount: num(a.paperCount) ?? 0,
    orcid: str(obj(a.externalIds).ORCID) || null,
  }));
}

export function parseS2Papers(json: unknown, selfName: string): Work[] {
  return arr(obj(json).data).map((p) => ({
    source: "semantic_scholar" as const,
    externalId: str(p.paperId),
    title: str(p.title),
    year: num(p.year),
    venue: str(p.venue) || null,
    url: str(p.url) || null,
    coauthors: arr(p.authors)
      .map((a) => str(a.name))
      .filter((n) => n && !namesMatch(n, selfName))
      .slice(0, 12),
  }));
}

async function semanticScholar(q: ScholarQuery, fetchImpl: Fetch, now: Date): Promise<ScholarRecord | null> {
  const base = "https://api.semanticscholar.org/graph/v1";
  const authors = parseS2Authors(await getJson(`${base}/author/search?query=${encodeURIComponent(q.name)}&fields=name,affiliations,paperCount,externalIds&limit=10`, fetchImpl)).filter((a) =>
    namesMatch(a.name, q.name),
  );
  const atUni = q.university ? authors.filter((a) => a.affiliations.some((x) => sameUniversity(x, q.university))) : [];
  const pick = (atUni.length ? atUni : authors.length === 1 ? authors : []).sort((a, b) => b.paperCount - a.paperCount)[0];
  if (!pick) return null;
  const since = recentSince(now);
  const works = parseS2Papers(await getJson(`${base}/author/${pick.id}/papers?fields=title,year,venue,url,authors&limit=100`, fetchImpl), pick.name)
    .filter((w) => (w.year ?? 0) >= since - 2)
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0))
    .slice(0, 25);
  return {
    source: "semantic_scholar",
    name: pick.name,
    ids: { semanticScholarId: pick.id, ...(pick.orcid ? { orcid: pick.orcid } : {}) },
    affiliations: pick.affiliations.map((u) => ({ university: u, country: null, firstYear: null, lastYear: null, current: true, ended: false, source: "semantic_scholar" as const, url: null })),
    topics: [],
    works,
    recentCount: works.filter((w) => (w.year ?? 0) >= since).length,
    profileUrl: `https://www.semanticscholar.org/author/${pick.id}`,
  };
}

// --- DBLP ----------------------------------------------------------------------------------------------------------

export function parseDblpAuthors(json: unknown) {
  const hits = obj(obj(obj(json).result).hits).hit;
  return arr(hits).map((h) => {
    const info = obj(h.info);
    const notes = obj(info.notes).note;
    const noteList = Array.isArray(notes) ? notes : notes ? [notes] : [];
    return {
      name: str(info.author),
      pid: str(info.url).replace(/^https?:\/\/dblp\.org\/pid\//, ""),
      affiliations: noteList
        .map((n) => obj(n))
        .filter((n) => n["@type"] === "affiliation")
        .map((n) => str(n.text))
        .filter(Boolean),
    };
  });
}

function xmlText(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
}

export function parseDblpPerson(xml: string, selfName: string): Work[] {
  const out: Work[] = [];
  const re = /<(article|inproceedings|incollection|book|proceedings)\b[^>]*\bkey="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < 200) {
    const body = m[3];
    const title = xmlText(/<title>([\s\S]*?)<\/title>/.exec(body)?.[1] ?? "");
    if (!title) continue;
    const year = Number(/<year>(\d{4})<\/year>/.exec(body)?.[1]) || null;
    const venue = xmlText(/<(journal|booktitle)>([\s\S]*?)<\/\1>/.exec(body)?.[2] ?? "") || null;
    const url = xmlText(/<ee[^>]*>([\s\S]*?)<\/ee>/.exec(body)?.[1] ?? "") || null;
    const authors = [...body.matchAll(/<author[^>]*>([\s\S]*?)<\/author>/g)].map((a) => xmlText(a[1]).replace(/\s\d{4}$/, ""));
    out.push({ source: "dblp", externalId: m[2], title: title.replace(/\.$/, ""), year, venue, url, coauthors: authors.filter((a) => !namesMatch(a, selfName)).slice(0, 12) });
  }
  return out;
}

async function dblp(q: ScholarQuery, fetchImpl: Fetch, now: Date): Promise<ScholarRecord | null> {
  const authors = parseDblpAuthors(await getJson(`https://dblp.org/search/author/api?q=${encodeURIComponent(q.name)}&format=json&h=10`, fetchImpl)).filter((a) => namesMatch(a.name, q.name));
  const atUni = q.university ? authors.filter((a) => a.affiliations.some((x) => sameUniversity(x, q.university))) : [];
  const pick = (atUni.length ? atUni : authors.length === 1 ? authors : [])[0];
  if (!pick?.pid) return null;
  const xml = await getJson(`https://dblp.org/pid/${pick.pid}.xml`, fetchImpl, "application/xml");
  const since = recentSince(now);
  const works = typeof xml === "string" ? parseDblpPerson(xml, pick.name).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)) : [];
  return {
    source: "dblp",
    name: pick.name,
    ids: { dblpPid: pick.pid },
    affiliations: pick.affiliations.map((u) => ({ university: u, country: null, firstYear: null, lastYear: null, current: true, ended: false, source: "dblp" as const, url: `https://dblp.org/pid/${pick.pid}` })),
    topics: [],
    works: works.slice(0, 25),
    recentCount: works.filter((w) => (w.year ?? 0) >= since).length,
    profileUrl: `https://dblp.org/pid/${pick.pid}`,
  };
}

// --- ORCID ---------------------------------------------------------------------------------------------------------

export function parseOrcidEmployments(json: unknown, orcid: string): AffiliationClaim[] {
  const out: AffiliationClaim[] = [];
  for (const group of arr(obj(json)["affiliation-group"])) {
    for (const s of arr(group.summaries)) {
      const e = obj(s["employment-summary"]);
      const org = obj(e.organization);
      const name = str(org.name);
      if (!name) continue;
      const start = num(obj(obj(e["start-date"]).year).value);
      const end = num(obj(obj(e["end-date"]).year).value);
      out.push({
        university: name,
        country: str(obj(org.address).country) || null,
        firstYear: start,
        lastYear: end,
        current: !e["end-date"],
        ended: Boolean(e["end-date"]),
        source: "orcid",
        url: `https://orcid.org/${orcid}`,
      });
    }
  }
  return out;
}

async function orcidEmployments(orcid: string, fetchImpl: Fetch): Promise<AffiliationClaim[]> {
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) return [];
  return parseOrcidEmployments(await getJson(`https://pub.orcid.org/v3.0/${orcid}/employments`, fetchImpl), orcid);
}

// --- Combined lookup -------------------------------------------------------------------------------------------------

/**
 * OpenAlex first, then Semantic Scholar, then DBLP. ORCID employment history is
 * added whenever an ORCID iD is known. Returns null rather than guessing between
 * people who share a name.
 */
export function createScholarLookup(options: { fetchImpl?: Fetch; now?: () => Date } = {}): ScholarLookup {
  const fetchImpl = options.fetchImpl ?? fetch;
  return async (q) => {
    const now = options.now?.() ?? new Date();
    const record = (await openAlex(q, fetchImpl, now)) ?? (await semanticScholar(q, fetchImpl, now)) ?? (await dblp(q, fetchImpl, now));
    const orcid = q.orcid ?? record?.ids.orcid;
    if (!orcid) return record;
    const employment = await orcidEmployments(orcid, fetchImpl);
    if (!record) {
      return employment.length
        ? { source: "orcid", name: q.name, ids: { orcid }, affiliations: employment, topics: [], works: [], recentCount: 0, profileUrl: `https://orcid.org/${orcid}` }
        : null;
    }
    return { ...record, ids: { ...record.ids, orcid }, affiliations: [...record.affiliations, ...employment] };
  };
}
