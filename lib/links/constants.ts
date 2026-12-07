/** Bidirectional links (SPEC §K.2). Dependency-free. */
export const LINK_TYPES = ["project", "document", "cv_version", "email_draft", "statement", "opportunity", "professor"] as const;
export type LinkType = (typeof LINK_TYPES)[number];
export const LINK_TYPE_LABELS: Record<LinkType, string> = {
  project: "Project",
  document: "Document",
  cv_version: "CV version",
  email_draft: "Email draft",
  statement: "Statement",
  opportunity: "Opportunity",
  professor: "Professor",
};

/** Which pairs may be linked: items link to targets, and projects to each other. */
export function linkAllowed(a: LinkType, b: LinkType): boolean {
  const targets: LinkType[] = ["opportunity", "professor"];
  const items: LinkType[] = ["project", "document", "cv_version", "email_draft", "statement"];
  if (a === "project" && b === "project") return true;
  return (items.includes(a) && targets.includes(b)) || (items.includes(b) && targets.includes(a));
}

/** Store each pair once, in a fixed order, so a link is the same from both sides. */
export function orderPair(a: { type: LinkType; id: string }, b: { type: LinkType; id: string }) {
  return `${a.type}:${a.id}` <= `${b.type}:${b.id}` ? [a, b] : [b, a];
}
