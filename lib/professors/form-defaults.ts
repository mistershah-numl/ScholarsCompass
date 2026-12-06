import type { professorEmails, professors } from "@/lib/db/schema";
import type { ProfessorFormInput } from "./schemas";

/** Form values for editing a stored professor (user's own entry or an admin edit). */
export function professorFormDefaults(p: typeof professors.$inferSelect, emails: (typeof professorEmails.$inferSelect)[]): ProfessorFormInput {
  return {
    fullName: p.fullName,
    university: p.university,
    profileUrl: p.profileUrl,
    title: p.title,
    department: p.department ?? "",
    lab: p.lab ?? "",
    labUrl: p.labUrl ?? "",
    country: p.country ?? "",
    city: p.city ?? "",
    researchAreas: p.researchAreas,
    researchSummary: p.researchSummary ?? "",
    emails: emails.filter((e) => e.state !== "outdated").map((e) => e.email),
    supervisionLanguages: p.supervisionLanguages,
    applicationInstructions: p.applicationInstructions ?? "",
    doNotEmail: p.doNotEmail,
  };
}
